import { buildRedisConnection } from './redis.config';

const getter = (env: Record<string, string>) => ({
  get: (k: string) => env[k] as any,
});

describe('buildRedisConnection', () => {
  it('defaults to localhost:6379 without auth', () => {
    expect(buildRedisConnection(getter({}))).toEqual({
      host: 'localhost',
      port: 6379,
    });
  });

  it('passes credentials and TLS through', () => {
    expect(
      buildRedisConnection(
        getter({
          REDIS_HOST: 'r',
          REDIS_PORT: '6380',
          REDIS_USERNAME: 'u',
          REDIS_PASSWORD: 'p',
          REDIS_TLS: 'true',
        }),
      ),
    ).toEqual({ host: 'r', port: 6380, username: 'u', password: 'p', tls: {} });
  });

  it('ignores an empty password', () => {
    expect(
      buildRedisConnection(getter({ REDIS_PASSWORD: '' })),
    ).not.toHaveProperty('password');
  });
});
