import { assertMockPaymentsAllowed, resolvePaymentMode } from './payment-mode';

describe('resolvePaymentMode', () => {
  it.each([
    [{ NODE_ENV: 'production' }],
    [{ NODE_ENV: 'production', CHAPA_SECRET_KEY: '' }],
    [{ NODE_ENV: 'production', CHAPA_SECRET_KEY: 'CHAPUBK_TEST-mockkey123' }],
    [{ NODE_ENV: 'production', PAYMENTS_MOCK_MODE: 'true' }],
  ])('is always live in production (%o)', (env) => {
    expect(resolvePaymentMode(env)).toBe('live');
  });

  it('is mock in development when no key is configured', () => {
    expect(resolvePaymentMode({ NODE_ENV: 'development' })).toBe('mock');
  });

  it('is mock in development when the key is a placeholder', () => {
    expect(
      resolvePaymentMode({
        CHAPA_SECRET_KEY: 'CHASECK_TEST-your-chapa-secret-key-here',
      }),
    ).toBe('mock');
  });

  it('can be forced to mock outside production', () => {
    expect(
      resolvePaymentMode({
        NODE_ENV: 'test',
        PAYMENTS_MOCK_MODE: 'true',
        CHAPA_SECRET_KEY: 'CHASECK_TEST-a1b2c3d4e5f6g7h8',
      }),
    ).toBe('mock');
  });

  it('is live in development with a real-looking key', () => {
    expect(
      resolvePaymentMode({
        NODE_ENV: 'development',
        CHAPA_SECRET_KEY: 'CHASECK_TEST-a1b2c3d4e5f6g7h8',
      }),
    ).toBe('live');
  });
});

describe('assertMockPaymentsAllowed', () => {
  it('throws in production', () => {
    expect(() => assertMockPaymentsAllowed({ NODE_ENV: 'production' })).toThrow(
      /not allowed in production/,
    );
  });

  it('allows development and test', () => {
    expect(() => assertMockPaymentsAllowed({ NODE_ENV: 'test' })).not.toThrow();
  });
});
