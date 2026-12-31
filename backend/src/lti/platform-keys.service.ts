import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { KeyObject } from 'crypto';
import { publicKeyFromJwk } from '../common/jws';
import { assertSafeOutboundUrl } from '../common/outbound-url';

interface CachedKeys {
  keys: Map<string, KeyObject>;
  fetchedAt: number;
}

const CACHE_MS = 10 * 60 * 1000;
const MIN_REFETCH_MS = 60 * 1000;

/**
 * Platform signing keys from each LMS's JWKS URL. Cached for 10 minutes; an unknown `kid` triggers
 * one early refetch (at most once a minute), which is how platforms rotate keys.
 */
@Injectable()
export class PlatformKeysService {
  private readonly logger = new Logger(PlatformKeysService.name);
  private readonly cache = new Map<string, CachedKeys>();

  async keyFor(jwksUrl: string, kid: string): Promise<KeyObject | null> {
    let entry = this.cache.get(jwksUrl);
    const now = Date.now();
    if (!entry || now - entry.fetchedAt > CACHE_MS) {
      entry = await this.fetch(jwksUrl);
    } else if (!entry.keys.has(kid) && now - entry.fetchedAt > MIN_REFETCH_MS) {
      entry = await this.fetch(jwksUrl);
    }
    return entry.keys.get(kid) ?? null;
  }

  private async fetch(jwksUrl: string): Promise<CachedKeys> {
    await assertSafeOutboundUrl(jwksUrl);
    const res = await axios.get<{ keys?: unknown }>(jwksUrl, {
      timeout: 5000,
      maxRedirects: 0,
      maxContentLength: 256 * 1024,
      headers: { Accept: 'application/json' },
      validateStatus: (s) => s === 200,
    });
    const keys = new Map<string, KeyObject>();
    const list = Array.isArray(res.data?.keys)
      ? (res.data.keys as unknown[])
      : [];
    for (const raw of list) {
      if (typeof raw !== 'object' || raw === null) continue;
      const jwk = raw as Record<string, unknown>;
      if (typeof jwk.kid !== 'string') continue;
      const key = publicKeyFromJwk(jwk);
      if (key) keys.set(jwk.kid, key);
    }
    if (keys.size === 0) this.logger.warn(`No usable RS256 keys at ${jwksUrl}`);
    const entry = { keys, fetchedAt: Date.now() };
    this.cache.set(jwksUrl, entry);
    return entry;
  }

  /** For tests. */
  clear(): void {
    this.cache.clear();
  }
}
