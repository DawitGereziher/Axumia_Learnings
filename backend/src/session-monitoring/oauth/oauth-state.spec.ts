import {
  InvalidOAuthStateError,
  OAUTH_STATE_TTL_MS,
  signOAuthState,
  verifyOAuthState,
} from './oauth-state';

const SECRET = 's'.repeat(48);
const NOW = 1_800_000_000_000;

function reason(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    if (err instanceof InvalidOAuthStateError) return err.reason;
    throw err;
  }
  return undefined;
}

describe('OAuth state', () => {
  it('round-trips the instructor id for the same platform before expiry', () => {
    const state = signOAuthState(SECRET, 'user-1', 'zoom', NOW);
    expect(verifyOAuthState(SECRET, state, 'zoom', NOW + 60_000)).toBe(
      'user-1',
    );
  });

  it('expires after about ten minutes', () => {
    expect(OAUTH_STATE_TTL_MS).toBe(10 * 60 * 1000);
    const state = signOAuthState(SECRET, 'user-1', 'google', NOW);
    expect(
      reason(() =>
        verifyOAuthState(SECRET, state, 'google', NOW + OAUTH_STATE_TTL_MS),
      ),
    ).toBe('expired');
  });

  it('rejects a state for the other platform', () => {
    const state = signOAuthState(SECRET, 'user-1', 'zoom', NOW);
    expect(reason(() => verifyOAuthState(SECRET, state, 'google', NOW))).toBe(
      'platform',
    );
  });

  it('rejects a state signed with another secret', () => {
    const state = signOAuthState('x'.repeat(48), 'user-1', 'zoom', NOW);
    expect(reason(() => verifyOAuthState(SECRET, state, 'zoom', NOW))).toBe(
      'signature',
    );
  });

  it('rejects a payload swapped to another instructor', () => {
    const state = signOAuthState(SECRET, 'user-1', 'zoom', NOW);
    const [, mac] = state.split('.');
    const forged = Buffer.from(
      JSON.stringify({ i: 'victim', p: 'zoom', e: NOW + 600_000, n: 'x' }),
    ).toString('base64url');
    expect(
      reason(() => verifyOAuthState(SECRET, `${forged}.${mac}`, 'zoom', NOW)),
    ).toBe('signature');
  });

  it('rejects the old unsigned JSON state and junk', () => {
    const legacy = Buffer.from(
      JSON.stringify({ instructorId: 'victim', platform: 'zoom' }),
    ).toString('base64url');
    expect(reason(() => verifyOAuthState(SECRET, legacy, 'zoom', NOW))).toBe(
      'malformed',
    );
    expect(reason(() => verifyOAuthState(SECRET, '', 'zoom', NOW))).toBe(
      'malformed',
    );
    expect(reason(() => verifyOAuthState(SECRET, 'a.b.c', 'zoom', NOW))).toBe(
      'malformed',
    );
    expect(reason(() => verifyOAuthState(SECRET, undefined, 'zoom', NOW))).toBe(
      'malformed',
    );
  });

  it('gives a different state each time (nonce)', () => {
    expect(signOAuthState(SECRET, 'u', 'zoom', NOW)).not.toBe(
      signOAuthState(SECRET, 'u', 'zoom', NOW),
    );
  });
});
