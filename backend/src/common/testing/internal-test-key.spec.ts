import { isInternalTestRequest } from './internal-test-key';

const KEY = 'k'.repeat(40);

describe('isInternalTestRequest', () => {
  it('is false when no key is configured', () => {
    expect(
      isInternalTestRequest('axumia-internal-regression-key-2026', {
        NODE_ENV: 'development',
      }),
    ).toBe(false);
  });
  it('is false in production even with the right key', () => {
    expect(
      isInternalTestRequest(KEY, {
        NODE_ENV: 'production',
        INTERNAL_TEST_KEY: KEY,
      }),
    ).toBe(false);
  });
  it('is true outside production with the configured key', () => {
    expect(
      isInternalTestRequest(KEY, { NODE_ENV: 'test', INTERNAL_TEST_KEY: KEY }),
    ).toBe(true);
  });
  it('is false for a wrong or missing key', () => {
    expect(
      isInternalTestRequest('nope', {
        NODE_ENV: 'test',
        INTERNAL_TEST_KEY: KEY,
      }),
    ).toBe(false);
    expect(
      isInternalTestRequest(undefined, {
        NODE_ENV: 'test',
        INTERNAL_TEST_KEY: KEY,
      }),
    ).toBe(false);
  });
});
