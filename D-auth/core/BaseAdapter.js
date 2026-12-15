/**
 * BaseAdapter — the storage interface D-auth needs. PgAdapter implements it for PostgreSQL;
 * test/support/MemoryAdapter.js implements it in memory for unit tests.
 *
 * The schema is owned by the host application's migrations (Prisma in this repository);
 * adapters never create or alter tables.
 *
 * User rows carry: id, email, password_hash, first_name, last_name, role, image, is_email_verified,
 * status ('active' | 'suspended' | 'deactivated'), token_version, failed_login_count, locked_until.
 */
const notImplemented = (name) => { throw new Error(`Adapter must implement "${name}"`); };

class BaseAdapter {
    async init() { /* optional connectivity check */ }

    // ── Users ────────────────────────────────────────────────────────────────
    async getUserByEmail(email) { notImplemented('getUserByEmail'); }
    async getUserById(id) { notImplemented('getUserById'); }
    async createUser(profile) { notImplemented('createUser'); }
    /** Password hash comparison; `password` is already normalised. */
    async verifyPassword(user, password) { notImplemented('verifyPassword'); }
    /** Set a new password, bump token_version (ends every session) and record password_changed_at. */
    async updatePassword(userId, newPassword) { notImplemented('updatePassword'); }
    /** Count a failed sign-in; lock until `lockUntil` once `threshold` is reached. Returns { lockedUntil }. */
    async recordLoginFailure(userId, { threshold, lockMs }) { notImplemented('recordLoginFailure'); }
    async recordLoginSuccess(userId) { notImplemented('recordLoginSuccess'); }
    /** Bump token_version and revoke every session family of the user. */
    async revokeAllUserSessions(userId, reason) { notImplemented('revokeAllUserSessions'); }
    /**
     * Current authorization state for a token:
     * { id, email, first_name, last_name, role, is_email_verified, status, token_version, session_active }
     */
    async getSessionState(userId, familyId) { notImplemented('getSessionState'); }

    // ── OAuth account linking ───────────────────────────────────────────────
    async linkAccount(userId, provider, providerAccountId) { notImplemented('linkAccount'); }
    async getUserByProvider(provider, providerAccountId) { notImplemented('getUserByProvider'); }

    // ── Refresh-token families ──────────────────────────────────────────────
    /** row: { userId, familyId, parentId, tokenHash, expiresAt, sessionExpiresAt, amr, userAgent, ip } */
    async createRefreshToken(row) { notImplemented('createRefreshToken'); }
    /**
     * Atomically rotate: look up `tokenHash`, mark it used and insert `child` in the same family.
     * Resolves to { status: 'rotated', familyId, userId, amr, sessionExpiresAt }
     *          or { status: 'not_found' | 'revoked' | 'expired' | 'superseded' }
     *          or { status: 'reuse', familyId, userId }   (family revoked by the adapter).
     */
    async rotateRefreshToken(tokenHash, child, { graceMs }) { notImplemented('rotateRefreshToken'); }
    /** Returns { familyId, userId } for a live token, or null. */
    async findRefreshToken(tokenHash) { notImplemented('findRefreshToken'); }
    async revokeFamily(familyId, reason) { notImplemented('revokeFamily'); }
    async setFamilyAmr(familyId, amr) { notImplemented('setFamilyAmr'); }

    // ── Password reset and email verification (secrets stored hashed) ───────
    async createPasswordResetToken(userId) { notImplemented('createPasswordResetToken'); }
    /** Peek at a reset token without using it up: returns { user_id } or null. */
    async findPasswordResetToken(token) { notImplemented('findPasswordResetToken'); }
    async consumePasswordResetToken(token) { notImplemented('consumePasswordResetToken'); }
    async createEmailVerification(userId) { notImplemented('createEmailVerification'); }
    async consumeEmailVerification(userId, code) { notImplemented('consumeEmailVerification'); }

    // ── MFA ─────────────────────────────────────────────────────────────────
    /** { user_id, secret_enc, confirmed_at, last_used_step } or null */
    async getMfaFactor(userId) { notImplemented('getMfaFactor'); }
    async savePendingMfaFactor(userId, secretEnc) { notImplemented('savePendingMfaFactor'); }
    async confirmMfaFactor(userId) { notImplemented('confirmMfaFactor'); }
    /** Record a used TOTP step; resolves false when that step (or a later one) was already used. */
    async useMfaStep(userId, step) { notImplemented('useMfaStep'); }
    async deleteMfaFactor(userId) { notImplemented('deleteMfaFactor'); }
    async replaceRecoveryCodes(userId, codeHashes) { notImplemented('replaceRecoveryCodes'); }
    async consumeRecoveryCode(userId, codeHash) { notImplemented('consumeRecoveryCode'); }
    async countRecoveryCodes(userId) { notImplemented('countRecoveryCodes'); }

    // ── Privacy (phase 7) ───────────────────────────────────────────────────
    /** entries: [{ purpose, granted, version }]; ctx: { source, ip, userAgent }. Optional. */
    async recordConsents(userId, entries, ctx) { /* adapters without a consent table skip it */ }

    // ── Audit ───────────────────────────────────────────────────────────────
    /** event: { actorId, actorRole, action, targetType, targetId, outcome, metadata, ip, userAgent, requestId } */
    async recordAuditEvent(event) { notImplemented('recordAuditEvent'); }
}

module.exports = BaseAdapter;
