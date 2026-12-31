/**
 * In-memory D-auth adapter for tests. It follows the same rules as PgAdapter (hashed secrets, rotation,
 * reuse detection, lockout counters) so the HTTP flows can be tested without a database. The SQL itself is
 * covered by test/pg/*.test.js against a real Postgres.
 */
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const BaseAdapter = require('../../core/BaseAdapter');
const { sha256Hex, randomToken } = require('../../utils/crypto');

class MemoryAdapter extends BaseAdapter {
    constructor() {
        super();
        this.users = new Map();
        this.accounts = new Map();
        this.refresh = [];
        this.resets = [];
        this.verifications = [];
        this.factors = new Map();
        this.recovery = [];
        this.audit = [];
        this.lastEmailCode = null;
    }

    async init() {}

    async getUserByEmail(email) {
        const e = String(email || '').trim().toLowerCase();
        for (const u of this.users.values()) if (u.email === e) return { ...u };
        return null;
    }

    async getUserById(id) {
        const u = this.users.get(id);
        return u ? { ...u } : null;
    }

    async createUser(p) {
        const user = {
            id: crypto.randomUUID(),
            email: String(p.email).trim().toLowerCase(),
            password_hash: p.password ? await bcrypt.hash(p.password, 4) : null,
            first_name: p.first_name || '',
            last_name: p.last_name || '',
            role: p.role || 'student',
            image: p.image || null,
            is_email_verified: Boolean(p.is_email_verified),
            status: 'active',
            token_version: 0,
            failed_login_count: 0,
            locked_until: null,
            birth_date: p.birth_date || null,
            age_status: p.age_status || 'unknown',
        };
        this.users.set(user.id, user);
        return { ...user };
    }

    async recordConsents(userId, entries, ctx = {}) {
        this.consents = this.consents || [];
        for (const e of entries) this.consents.push({ user_id: userId, ...e, source: ctx.source, ip: ctx.ip });
    }

    async verifyPassword(user, password) {
        if (!user.password_hash) return false;
        return bcrypt.compare(password, user.password_hash);
    }

    async updatePassword(userId, password) {
        const u = this.users.get(userId);
        u.password_hash = await bcrypt.hash(password, 4);
        u.token_version += 1;
        u.failed_login_count = 0;
        u.locked_until = null;
        await this.revokeAllUserSessions(userId, 'password_changed');
    }

    async recordLoginFailure(userId, { threshold, lockMs }) {
        const u = this.users.get(userId);
        u.failed_login_count += 1;
        if (u.failed_login_count >= threshold) {
            u.failed_login_count = 0;
            u.locked_until = new Date(Date.now() + lockMs);
        }
        return { lockedUntil: u.locked_until };
    }

    async recordLoginSuccess(userId) {
        const u = this.users.get(userId);
        u.failed_login_count = 0;
        u.locked_until = null;
    }

    async revokeAllUserSessions(userId, reason) {
        this.users.get(userId).token_version += 1;
        for (const r of this.refresh) if (r.userId === userId && !r.revokedAt) { r.revokedAt = new Date(); r.reason = reason; }
    }

    async getSessionState(userId, familyId) {
        const u = this.users.get(userId);
        if (!u) return null;
        const active = this.refresh.some((r) => r.familyId === familyId && r.userId === userId && !r.revokedAt &&
            r.sessionExpiresAt.getTime() > Date.now());
        return { ...u, session_active: active };
    }

    async linkAccount(userId, provider, id) { this.accounts.set(`${provider}:${id}`, userId); }
    async getUserByProvider(provider, id) { return this.accounts.get(`${provider}:${id}`) || null; }

    async createRefreshToken(row) {
        this.refresh.push({ ...row, id: crypto.randomUUID(), usedAt: null, revokedAt: null });
    }

    async rotateRefreshToken(tokenHash, child, { graceMs }) {
        const row = this.refresh.find((r) => r.tokenHash === tokenHash);
        if (!row) return { status: 'not_found' };
        if (row.revokedAt) return { status: 'revoked' };
        if (row.usedAt) {
            if (Date.now() - row.usedAt.getTime() <= graceMs) return { status: 'superseded' };
            await this.revokeFamily(row.familyId, 'reuse_detected');
            return { status: 'reuse', familyId: row.familyId, userId: row.userId };
        }
        if (row.expiresAt.getTime() <= Date.now() || row.sessionExpiresAt.getTime() <= Date.now()) return { status: 'expired' };
        row.usedAt = new Date();
        const expiresAt = new Date(Math.min(child.expiresAt.getTime(), row.sessionExpiresAt.getTime()));
        this.refresh.push({
            id: crypto.randomUUID(), userId: row.userId, familyId: row.familyId, parentId: row.id,
            tokenHash: child.tokenHash, expiresAt, sessionExpiresAt: row.sessionExpiresAt, amr: row.amr,
            usedAt: null, revokedAt: null,
        });
        return { status: 'rotated', familyId: row.familyId, userId: row.userId, amr: row.amr, expiresAt, sessionExpiresAt: row.sessionExpiresAt };
    }

    async findRefreshToken(tokenHash) {
        const row = this.refresh.find((r) => r.tokenHash === tokenHash);
        return row ? { familyId: row.familyId, userId: row.userId } : null;
    }

    async revokeFamily(familyId, reason) {
        for (const r of this.refresh) if (r.familyId === familyId && !r.revokedAt) { r.revokedAt = new Date(); r.reason = reason; }
    }

    async setFamilyAmr(familyId, amr) {
        for (const r of this.refresh) if (r.familyId === familyId) r.amr = amr;
    }

    async createPasswordResetToken(userId) {
        const token = randomToken(32);
        this.resets = this.resets.filter((r) => r.userId !== userId);
        this.resets.push({ userId, hash: sha256Hex(token), used: false, expiresAt: Date.now() + 3600e3 });
        return token;
    }

    async findPasswordResetToken(token) {
        const r = this.resets.find((x) => x.hash === sha256Hex(token) && !x.used && x.expiresAt > Date.now());
        return r ? { user_id: r.userId } : null;
    }

    async consumePasswordResetToken(token) {
        const r = this.resets.find((x) => x.hash === sha256Hex(token) && !x.used && x.expiresAt > Date.now());
        if (!r) return null;
        r.used = true;
        return { user_id: r.userId };
    }

    async createEmailVerification(userId) {
        const code = crypto.randomInt(100000, 1000000).toString();
        this.verifications = this.verifications.filter((v) => v.userId !== userId);
        this.verifications.push({ userId, hash: sha256Hex(`${userId}:${code}`), attempts: 0, used: false });
        this.lastEmailCode = code;
        return code;
    }

    async consumeEmailVerification(userId, code) {
        const v = this.verifications.find((x) => x.userId === userId && !x.used);
        if (!v || v.attempts >= 5) return false;
        if (v.hash !== sha256Hex(`${userId}:${code}`)) { v.attempts += 1; return false; }
        v.used = true;
        this.users.get(userId).is_email_verified = true;
        return true;
    }

    async getMfaFactor(userId) { const f = this.factors.get(userId); return f ? { ...f } : null; }
    async savePendingMfaFactor(userId, secretEnc) {
        this.factors.set(userId, { user_id: userId, type: 'totp', secret_enc: secretEnc, confirmed_at: null, last_used_step: null });
    }
    async confirmMfaFactor(userId) { this.factors.get(userId).confirmed_at = new Date(); }
    async useMfaStep(userId, step) {
        const f = this.factors.get(userId);
        if (!f || (f.last_used_step !== null && f.last_used_step >= step)) return false;
        f.last_used_step = step;
        return true;
    }
    async deleteMfaFactor(userId) {
        this.factors.delete(userId);
        this.recovery = this.recovery.filter((r) => r.userId !== userId);
    }
    async replaceRecoveryCodes(userId, hashes) {
        this.recovery = this.recovery.filter((r) => r.userId !== userId).concat(hashes.map((h) => ({ userId, hash: h, used: false })));
    }
    async consumeRecoveryCode(userId, hash) {
        const r = this.recovery.find((x) => x.userId === userId && x.hash === hash && !x.used);
        if (!r) return false;
        r.used = true;
        return true;
    }
    async countRecoveryCodes(userId) { return this.recovery.filter((r) => r.userId === userId && !r.used).length; }

    async recordAuditEvent(e) { this.audit.push(e); }
}

module.exports = MemoryAdapter;
