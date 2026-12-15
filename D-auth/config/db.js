const { Pool } = require('pg');

/**
 * Creates a pg pool from DATABASE_URL (or the standard PG* variables).
 * Nothing connects until this is called, so requiring D-auth has no side effects.
 */
function createPool(options = {}) {
    const pool = new Pool({
        ...(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {}),
        max: Number(process.env.D_AUTH_DB_POOL_MAX || 5),
        ...options,
    });
    pool.on('error', (err) => {
        // An idle client failing is not fatal: the pool drops it and opens a new one when needed.
        console.error('[D-auth] Idle database client error:', err.message);
    });
    return pool;
}

module.exports = { createPool };
