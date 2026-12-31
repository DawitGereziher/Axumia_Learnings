const BaseAdapter = require('../core/BaseAdapter');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { sha256Hex, randomToken } = require('../utils/crypto');

const SALT_ROUNDS = 12;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;          // 1 hour
const EMAIL_CODE_TTL_MS = 24 * 60 * 60 * 1000;      // 24 hours
const EMAIL_CODE_MAX_ATTEMPTS = 5;

const USER_COLUMNS = `id, email, password_hash, first_name, last_name, role, image, is_email_verified,
    status, token_version, failed_login_count, locked_until, created_at, age_status`;

function emailCodeHash(userId, code) {
    return sha256Hex(`${userId}:${String(code).trim()}`);
}

/**
 * PostgreSQL adapter. Tables are created by the API's Prisma migrations
 * (backend/prisma/migrations); this class only reads and writes rows.
 */
class PgAdapter extends BaseAdapter {
    constructor(pool) {
        super();
        this.pool = pool;
    }

    async init() {
        // Fail fast with a clear message if the migrations have not been applied.
        try {
            await this.pool.query('SELECT token_hash, family_id FROM refresh_tokens LIMIT 0');
        } catch (err) {
            console.error('[D-auth] Auth tables are missing or outdated. Run `npx prisma migrate deploy` in backend/.', err.message);
        }
    }

    async _tx(fn) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const result = await fn(client);
            await client.query('COMMIT');
            return result;
        } catch (err) {
            await client.query('ROLLBACK').catch(() => {});
            throw err;
        } finally {
            client.release();
        }
    }

    // ── Users ─────────────────────────────────────────────────────────────────

    async getUserByEmail(email) {
        const normalized = String(email || '').trim().toLowerCase();
        // Emails are stored lower-case (the phase 2 migration normalised existing rows); the second,
        // case-insensitive query only runs on a miss, for rows that could not be normalised.
        const exact = await this.pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE email = $1`, [normalized]);
        if (exact.rows[0]) return exact.rows[0];
        const { rows } = await this.pool.query(
            `SELECT ${USER_COLUMNS} FROM users WHERE lower(email) = $1 LIMIT 1`, [normalized]);
        return rows[0] || null;
    }

    async getUserById(id) {
        const { rows } = await this.pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
        return rows[0] || null;
    }

    async createUser(profile) {
        const password_hash = profile.password ? await bcrypt.hash(profile.password, SALT_ROUNDS) : null;
        const first_name = profile.first_name || (profile.name ? profile.name.split(' ')[0] : '') || '';
        const last_name = profile.last_name || (profile.name ? profile.name.split(' ').slice(1).join(' ') : '') || '';
        const userId = crypto.randomUUID();

        const { rows } = await this.pool.query(
            `INSERT INTO users (id, email, password_hash, first_name, last_name, role, image, is_email_verified,
                                password_changed_at, birth_date, age_status)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $3::text IS NULL THEN NULL ELSE NOW() END, $9::date, $10)
             RETURNING ${USER_COLUMNS}`,
            [userId, String(profile.email).trim().toLowerCase(), password_hash, first_name, last_name,
                profile.role || 'student', profile.image || null, Boolean(profile.is_email_verified),
                profile.birth_date || null, profile.age_status || 'unknown']
        );
        const user = rows[0];
        if (user && user.role === 'instructor') {
            try {
                await this.pool.query(
                    `INSERT INTO instructor_profiles (id, user_id, kyc_status, is_active, hourly_rate, total_students, total_sessions, avg_rating, created_at, updated_at)
                     VALUES (gen_random_uuid(), $1, 'pending', true, 0, 0, 0, 0, NOW(), NOW())
                     ON CONFLICT (user_id) DO NOTHING`,
                    [userId]
                );
            } catch (err) {
                console.warn('[D-auth] Auto-creation of instructor_profile failed:', err.message);
            }
        }
        return user;
    }

    async verifyPassword(user, password) {
        if (!user || !user.password_hash) return false;
        return bcrypt.compare(password, user.password_hash);
    }

    async updatePassword(userId, newPassword) {
        const hash = await bcrypt.hash(newPassword, SALT_ROUNDS);
        await this._tx(async (c) => {
            await c.query(
                `UPDATE users SET password_hash = $1, password_changed_at = NOW(), token_version = token_version + 1,
                        failed_login_count = 0, locked_until = NULL, updated_at = NOW()
                 WHERE id = $2`, [hash, userId]);
            await c.query(
                `UPDATE refresh_tokens SET revoked_at = NOW(), revoked_reason = 'password_changed'
                 WHERE user_id = $1 AND revoked_at IS NULL`, [userId]);
        });
    }

    async recordLoginFailure(userId, { threshold, lockMs }) {
        const { rows } = await this.pool.query(
            `UPDATE users
                SET failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END,
                    locked_until = CASE WHEN failed_login_count + 1 >= $2
                                        THEN NOW() + ($3::bigint * INTERVAL '1 millisecond') ELSE locked_until END
              WHERE id = $1
              RETURNING locked_until`,
            [userId, threshold, lockMs]);
        // The counter restarts after a lock, so the next lock needs another full set of failures.
        return { lockedUntil: rows[0] ? rows[0].locked_until : null };
    }

    async recordLoginSuccess(userId) {
        await this.pool.query(
            `UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = NOW() WHERE id = $1`, [userId]);
    }

    async revokeAllUserSessions(userId, reason) {
        await this._tx(async (c) => {
            await c.query('UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1', [userId]);
            await c.query(
                `UPDATE refresh_tokens SET revoked_at = NOW(), revoked_reason = $2
                 WHERE user_id = $1 AND revoked_at IS NULL`, [userId, reason || 'revoked']);
        });
    }

    async getSessionState(userId, familyId) {
        const { rows } = await this.pool.query(
            `SELECT u.id, u.email, u.first_name, u.last_name, u.role, u.is_email_verified, u.status, u.token_version,
                    EXISTS (SELECT 1 FROM refresh_tokens r
                             WHERE r.family_id = $2 AND r.user_id = u.id
                               AND r.revoked_at IS NULL AND r.session_expires_at > NOW()) AS session_active
               FROM users u WHERE u.id = $1`, [userId, familyId]);
        return rows[0] || null;
    }

    // ── OAuth account linking ─────────────────────────────────────────────────

    async linkAccount(userId, provider, providerAccountId) {
        const { rows } = await this.pool.query(
            `INSERT INTO accounts (id, user_id, provider, provider_account_id)
             VALUES ($1,$2,$3,$4)
             ON CONFLICT (provider, provider_account_id) DO NOTHING
             RETURNING *`,
            [crypto.randomUUID(), userId, provider, providerAccountId]);
        return rows[0];
    }

    async getUserByProvider(provider, providerAccountId) {
        const { rows } = await this.pool.query(
            'SELECT user_id FROM accounts WHERE provider = $1 AND provider_account_id = $2',
            [provider, providerAccountId]);
        return rows[0] ? rows[0].user_id : null;
    }

    // ── Refresh-token families ────────────────────────────────────────────────

    async createRefreshToken(row) {
        await this.pool.query(
            `INSERT INTO refresh_tokens (id, user_id, token_hash, family_id, parent_id, expires_at, session_expires_at,
                                         amr, user_agent, ip)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [crypto.randomUUID(), row.userId, row.tokenHash, row.familyId, row.parentId || null, row.expiresAt,
                row.sessionExpiresAt, row.amr || [], (row.userAgent || '').slice(0, 512) || null,
                (row.ip || '').slice(0, 64) || null]);
    }

    async rotateRefreshToken(tokenHash, child, { graceMs }) {
        return this._tx(async (c) => {
            const { rows } = await c.query(
                `SELECT id, user_id, family_id, used_at, revoked_at, expires_at, session_expires_at, amr
                   FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`, [tokenHash]);
            const row = rows[0];
            if (!row) return { status: 'not_found' };
            if (row.revoked_at) return { status: 'revoked' };
            if (row.used_at) {
                if (Date.now() - new Date(row.used_at).getTime() <= graceMs) return { status: 'superseded' };
                await c.query(
                    `UPDATE refresh_tokens SET revoked_at = NOW(), revoked_reason = 'reuse_detected'
                     WHERE family_id = $1 AND revoked_at IS NULL`, [row.family_id]);
                return { status: 'reuse', familyId: row.family_id, userId: row.user_id };
            }
            const now = Date.now();
            if (new Date(row.expires_at).getTime() <= now || new Date(row.session_expires_at).getTime() <= now) {
                return { status: 'expired' };
            }
            await c.query('UPDATE refresh_tokens SET used_at = NOW(), last_used_at = NOW() WHERE id = $1', [row.id]);
            const expiresAt = new Date(Math.min(child.expiresAt.getTime(), new Date(row.session_expires_at).getTime()));
            await c.query(
                `INSERT INTO refresh_tokens (id, user_id, token_hash, family_id, parent_id, expires_at, session_expires_at,
                                             amr, user_agent, ip)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
                [crypto.randomUUID(), row.user_id, child.tokenHash, row.family_id, row.id, expiresAt,
                    row.session_expires_at, row.amr || [], (child.userAgent || '').slice(0, 512) || null,
                    (child.ip || '').slice(0, 64) || null]);
            return {
                status: 'rotated', familyId: row.family_id, userId: row.user_id, amr: row.amr || [],
                expiresAt, sessionExpiresAt: row.session_expires_at,
            };
        });
    }

    async findRefreshToken(tokenHash) {
        const { rows } = await this.pool.query(
            `SELECT family_id, user_id FROM refresh_tokens
              WHERE token_hash = $1 AND revoked_at IS NULL`, [tokenHash]);
        return rows[0] ? { familyId: rows[0].family_id, userId: rows[0].user_id } : null;
    }

    async revokeFamily(familyId, reason) {
        await this.pool.query(
            `UPDATE refresh_tokens SET revoked_at = NOW(), revoked_reason = $2
             WHERE family_id = $1 AND revoked_at IS NULL`, [familyId, reason || 'logout']);
    }

    async setFamilyAmr(familyId, amr) {
        await this.pool.query('UPDATE refresh_tokens SET amr = $2 WHERE family_id = $1', [familyId, amr]);
    }

    // ── Password reset ────────────────────────────────────────────────────────

    async createPasswordResetToken(userId) {
        const token = randomToken(32);
        await this._tx(async (c) => {
            await c.query('DELETE FROM password_reset_tokens WHERE user_id = $1', [userId]);
            await c.query(
                'INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)',
                [crypto.randomUUID(), userId, sha256Hex(token), new Date(Date.now() + RESET_TOKEN_TTL_MS)]);
        });
        return token;
    }

    async findPasswordResetToken(token) {
        const { rows } = await this.pool.query(
            `SELECT user_id FROM password_reset_tokens
              WHERE token_hash = $1 AND used = FALSE AND expires_at > NOW()`, [sha256Hex(token)]);
        return rows[0] || null;
    }

    async consumePasswordResetToken(token) {
        const { rows } = await this.pool.query(
            `UPDATE password_reset_tokens SET used = TRUE
              WHERE token_hash = $1 AND used = FALSE AND expires_at > NOW()
              RETURNING user_id`, [sha256Hex(token)]);
        return rows[0] || null;
    }

    // ── Email verification ────────────────────────────────────────────────────

    async createEmailVerification(userId) {
        const code = crypto.randomInt(100000, 1000000).toString();
        await this._tx(async (c) => {
            await c.query('DELETE FROM email_verifications WHERE user_id = $1', [userId]);
            await c.query(
                'INSERT INTO email_verifications (id, user_id, code_hash, expires_at) VALUES ($1,$2,$3,$4)',
                [crypto.randomUUID(), userId, emailCodeHash(userId, code), new Date(Date.now() + EMAIL_CODE_TTL_MS)]);
        });
        return code;
    }

    async consumeEmailVerification(userId, code) {
        return this._tx(async (c) => {
            const { rows } = await c.query(
                `SELECT id, code_hash, attempts FROM email_verifications
                  WHERE user_id = $1 AND used = FALSE AND expires_at > NOW()
                  ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [userId]);
            const record = rows[0];
            if (!record || record.attempts >= EMAIL_CODE_MAX_ATTEMPTS) return false;
            if (record.code_hash !== emailCodeHash(userId, code)) {
                await c.query('UPDATE email_verifications SET attempts = attempts + 1 WHERE id = $1', [record.id]);
                return false;
            }
            await c.query('UPDATE email_verifications SET used = TRUE WHERE id = $1', [record.id]);
            await c.query('UPDATE users SET is_email_verified = TRUE, updated_at = NOW() WHERE id = $1', [userId]);
            return true;
        });
    }

    // ── MFA ───────────────────────────────────────────────────────────────────

    async getMfaFactor(userId) {
        const { rows } = await this.pool.query(
            'SELECT user_id, secret_enc, confirmed_at, last_used_step FROM user_mfa_factors WHERE user_id = $1', [userId]);
        return rows[0] || null;
    }

    async savePendingMfaFactor(userId, secretEnc) {
        await this.pool.query(
            `INSERT INTO user_mfa_factors (user_id, type, secret_enc, confirmed_at, last_used_step, created_at, updated_at)
             VALUES ($1, 'totp', $2, NULL, NULL, NOW(), NOW())
             ON CONFLICT (user_id) DO UPDATE
               SET secret_enc = EXCLUDED.secret_enc, confirmed_at = NULL, last_used_step = NULL, updated_at = NOW()
             WHERE user_mfa_factors.confirmed_at IS NULL`, [userId, secretEnc]);
    }

    async confirmMfaFactor(userId) {
        await this.pool.query(
            'UPDATE user_mfa_factors SET confirmed_at = NOW(), updated_at = NOW() WHERE user_id = $1', [userId]);
    }

    async useMfaStep(userId, step) {
        const { rowCount } = await this.pool.query(
            `UPDATE user_mfa_factors SET last_used_step = $2, updated_at = NOW()
              WHERE user_id = $1 AND (last_used_step IS NULL OR last_used_step < $2)`, [userId, step]);
        return rowCount === 1;
    }

    async deleteMfaFactor(userId) {
        await this._tx(async (c) => {
            await c.query('DELETE FROM mfa_recovery_codes WHERE user_id = $1', [userId]);
            await c.query('DELETE FROM user_mfa_factors WHERE user_id = $1', [userId]);
        });
    }

    async replaceRecoveryCodes(userId, codeHashes) {
        await this._tx(async (c) => {
            await c.query('DELETE FROM mfa_recovery_codes WHERE user_id = $1', [userId]);
            for (const hash of codeHashes) {
                await c.query(
                    'INSERT INTO mfa_recovery_codes (id, user_id, code_hash) VALUES ($1,$2,$3)',
                    [crypto.randomUUID(), userId, hash]);
            }
        });
    }

    async consumeRecoveryCode(userId, codeHash) {
        const { rowCount } = await this.pool.query(
            `UPDATE mfa_recovery_codes SET used_at = NOW()
              WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`, [userId, codeHash]);
        return rowCount === 1;
    }

    async countRecoveryCodes(userId) {
        const { rows } = await this.pool.query(
            'SELECT COUNT(*)::int AS n FROM mfa_recovery_codes WHERE user_id = $1 AND used_at IS NULL', [userId]);
        return rows[0] ? rows[0].n : 0;
    }

    // ── Audit ─────────────────────────────────────────────────────────────────

    /** Consent records (phase 7). The table only accepts inserts. */
    async recordConsents(userId, entries, ctx = {}) {
        if (!entries || entries.length === 0) return;
        const base = Date.now();
        for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            await this.pool.query(
                `INSERT INTO consent_records (user_id, purpose, granted, version, source, ip, user_agent, recorded_at)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
                [userId, e.purpose, Boolean(e.granted), e.version || null, String(ctx.source || 'signup').slice(0, 20),
                    ctx.ip ? String(ctx.ip).slice(0, 64) : null, ctx.userAgent ? String(ctx.userAgent).slice(0, 512) : null,
                    new Date(base + i)]
            );
        }
    }

    async recordAuditEvent(e) {
        await this.pool.query(
            `INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, outcome, metadata,
                                     ip, user_agent, request_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [e.actorId || null, e.actorRole || null, e.action, e.targetType || null, e.targetId || null,
                e.outcome || 'success', e.metadata ? JSON.stringify(e.metadata) : null,
                (e.ip || '').slice(0, 64) || null, (e.userAgent || '').slice(0, 512) || null,
                (e.requestId || '').slice(0, 100) || null]);
    }
}

module.exports = PgAdapter;
