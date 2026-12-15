/**
 * One-time OAuth hand-off codes. A store needs two operations:
 *   put(code, value, ttlMs)  and  take(code) → value | null  (read and delete atomically).
 * The API uses Redis (GETDEL) so codes work across replicas and restarts; this in-memory
 * store is for the standalone demo server and tests.
 */
class MemoryOAuthCodeStore {
    constructor() { this.map = new Map(); }

    async put(code, value, ttlMs) {
        this.map.set(code, { value, expiresAt: Date.now() + ttlMs });
        if (this.map.size > 10_000) this._sweep();
    }

    async take(code) {
        const entry = this.map.get(code);
        this.map.delete(code);
        if (!entry || Date.now() > entry.expiresAt) return null;
        return entry.value;
    }

    _sweep() {
        const now = Date.now();
        for (const [k, v] of this.map) if (now > v.expiresAt) this.map.delete(k);
    }
}

/** Adapter for an ioredis-compatible client. */
class RedisOAuthCodeStore {
    constructor(redis, prefix = 'd-auth:oauth-code:') {
        this.redis = redis;
        this.prefix = prefix;
    }

    async put(code, value, ttlMs) {
        await this.redis.set(this.prefix + code, JSON.stringify(value), 'PX', ttlMs);
    }

    async take(code) {
        const raw = await this.redis.getdel(this.prefix + code);
        return raw ? JSON.parse(raw) : null;
    }
}

module.exports = { MemoryOAuthCodeStore, RedisOAuthCodeStore };
