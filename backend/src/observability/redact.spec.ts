import { redact, redactValue } from './redact';

describe('redact', () => {
  it('hides bearer tokens, JWTs and secret key=value pairs', () => {
    const jwt =
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
    const out = redact(
      `Authorization: Bearer abcdefghijklmnop token=${jwt} password=hunter22 &signature=abc123 ok`,
    );
    expect(out).not.toContain('abcdefghijklmnop');
    expect(out).not.toContain('hunter22');
    expect(out).not.toContain('abc123');
    expect(out).not.toContain(jwt);
    expect(out).toContain('ok');
  });

  it('keeps the domain of an email address and hides the mailbox', () => {
    expect(redact('sent to dawit.g@example.org')).toBe(
      'sent to d***@example.org',
    );
  });

  it('leaves ordinary text alone', () => {
    const text = 'Payment tx_abc settled for course 42 in 120 ms';
    expect(redact(text)).toBe(text);
  });
});

describe('redactValue', () => {
  it('drops secret fields and redacts nested strings', () => {
    expect(
      redactValue({
        password: 'x',
        nested: { refresh_token: 'y', note: 'mail a@b.co', code: 'P2002' },
        list: ['Bearer abcdefghijkl'],
      }),
    ).toEqual({
      password: '[redacted]',
      nested: {
        refresh_token: '[redacted]',
        note: 'mail a***@b.co',
        code: 'P2002',
      },
      list: ['Bearer [redacted]'],
    });
  });

  it('turns errors into plain objects and stops at depth 5', () => {
    const err = redactValue(new Error('failed for x@y.com')) as Record<
      string,
      unknown
    >;
    expect(err.message).toBe('failed for x***@y.com');
    let deep: Record<string, unknown> = {};
    const root = deep;
    for (let i = 0; i < 8; i++) {
      deep.next = {};
      deep = deep.next as Record<string, unknown>;
    }
    expect(JSON.stringify(redactValue(root))).toContain('[truncated]');
  });
});
