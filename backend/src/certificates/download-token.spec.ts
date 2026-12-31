import {
  CERTIFICATE_LINK_TTL_MS,
  signCertificateLink,
  verifyCertificateLink,
} from './download-token';

describe('certificate download links', () => {
  const secret = 'test-secret';
  const now = 1_700_000_000_000;

  it('accepts a fresh link for the same certificate', () => {
    const token = signCertificateLink(secret, 'user-1', 'AX-1', now);
    expect(verifyCertificateLink(secret, token, 'AX-1', now + 1000)).toBe(
      'user-1',
    );
  });

  it('refuses another certificate, an expired link and a forged one', () => {
    const token = signCertificateLink(secret, 'user-1', 'AX-1', now);
    expect(verifyCertificateLink(secret, token, 'AX-2', now)).toBeNull();
    expect(
      verifyCertificateLink(
        secret,
        token,
        'AX-1',
        now + CERTIFICATE_LINK_TTL_MS + 1,
      ),
    ).toBeNull();
    expect(verifyCertificateLink('other', token, 'AX-1', now)).toBeNull();
    expect(verifyCertificateLink(secret, 'garbage', 'AX-1', now)).toBeNull();
  });
});
