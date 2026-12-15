import type { RedisOptions } from 'ioredis';

type Getter = { get<T = string>(key: string): T | undefined };

/**
 * Single source for Redis connection settings, shared by BullMQ and the cache.
 * Honours REDIS_USERNAME / REDIS_PASSWORD (managed Redis requires auth) and
 * REDIS_TLS=true (managed Redis usually requires TLS).
 */
export function buildRedisConnection(config: Getter): RedisOptions {
  const port = Number(config.get<string>('REDIS_PORT') ?? 6379);
  const options: RedisOptions = {
    host: config.get<string>('REDIS_HOST') || 'localhost',
    port: Number.isInteger(port) ? port : 6379,
  };

  const username = config.get<string>('REDIS_USERNAME');
  const password = config.get<string>('REDIS_PASSWORD');
  if (username) options.username = username;
  if (password) options.password = password;
  if (config.get<string>('REDIS_TLS') === 'true') options.tls = {};

  return options;
}
