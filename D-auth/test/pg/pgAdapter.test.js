/**
 * Runs the main sign-in flows against PgAdapter and a real Postgres with the API's migrations applied.
 * Skipped unless D_AUTH_TEST_DATABASE_URL is set (CI sets it in the migrations job).
 * The database is wiped between runs: point it at a throwaway database only.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');

const URL_ = process.env.D_AUTH_TEST_DATABASE_URL;
const skip = !URL_ && 'D_AUTH_TEST_DATABASE_URL is not set';

const PASSWORD = 'correct horse battery';
const TEST_KEY = 't'.repeat(40);
const ENV = { INTERNAL_TEST_KEY: TEST_KEY, NODE_ENV: 'test', JWT_SECRET: 's'.repeat(48), ENCRYPTION_KEY: 'ef'.repeat(32), FRONTEND_URL: 'https://app.example.com', PASSWORD_BREACH_CHECK: 'false' };

test('PgAdapter: sign-in flows against Postgres', { skip }, async (t) => {
    const { Pool } = require('pg');
    const PgAdapter = require('../../adapters/PgAdapter');
    const { AuthManager } = require('../../core/AuthManager');
    const { hotp, base32Decode, timeStep } = require('../../utils/totp');

    const pool = new Pool({ connectionString: URL_, max: 3 });
    t.after(() => pool.end());
    // Remove only this test's account (its tokens and factors cascade). A TRUNCATE ... CASCADE
    // would reach the append-only finance tables, which refuse it by design.
    await pool.query('DELETE FROM users WHERE lower(email) = ANY($1)', [['pg.user@example.com', 'pg.teen@example.com']]);

    const sent = [];
    const adapter = new PgAdapter(pool);
    const manager = new AuthManager({
        adapter, env: ENV, appName: 'Axumia', session: { refreshGraceMs: 0 },
        emailService: { sendVerificationEmail: async (to, d) => sent.push(d), sendPasswordResetEmail: async (to, d) => sent.push(d) },
    });
    const app = express();
    // The flows below make more requests than the sign-in rate limit allows; the test key lifts it.
    app.use((req, res, next) => { req.headers['x-internal-test-key'] = TEST_KEY; next(); });
    app.use('/auth', manager.router);

    const reg = await request(app).post('/auth/register').send({ email: 'Pg.User@Example.com', password: PASSWORD, first_name: 'Pg', role: 'instructor' });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    assert.equal(reg.body.user.email, 'pg.user@example.com');
    const { rows: prof } = await pool.query('SELECT 1 FROM instructor_profiles WHERE user_id = $1', [reg.body.user.id]);
    assert.equal(prof.length, 1, 'instructor profile created');

    await t.test('case-insensitive login and email verification', async () => {
        await request(app).post('/auth/login').send({ email: 'PG.USER@example.com', password: PASSWORD }).expect(200);
        const auth = { Authorization: `Bearer ${reg.body.accessToken}` };
        await request(app).post('/auth/verify-email').set(auth).send({ code: '000000' }).expect(400);
        await request(app).post('/auth/verify-email').set(auth).send({ code: sent[0].code }).expect(200);
    });

    await t.test('refresh rotation and reuse detection', async () => {
        const second = await request(app).post('/auth/refresh').send({ refreshToken: reg.body.refreshToken });
        assert.equal(second.status, 200);
        const reuse = await request(app).post('/auth/refresh').send({ refreshToken: reg.body.refreshToken });
        assert.equal(reuse.body.code, 'REFRESH_REUSED');
        await request(app).post('/auth/refresh').send({ refreshToken: second.body.refreshToken }).expect(401);
        const { rows } = await pool.query(`SELECT count(*)::int AS n FROM refresh_tokens WHERE revoked_reason = 'reuse_detected'`);
        assert.ok(rows[0].n >= 2);
    });

    await t.test('lockout counter', async () => {
        for (let i = 0; i < 10; i++) await request(app).post('/auth/login').send({ email: 'pg.user@example.com', password: 'wrong wrong wrong' });
        await request(app).post('/auth/login').send({ email: 'pg.user@example.com', password: PASSWORD }).expect(429);
        await pool.query('UPDATE users SET locked_until = NULL WHERE email = $1', ['pg.user@example.com']);
    });

    await t.test('two-step verification', async () => {
        const login = await request(app).post('/auth/login').send({ email: 'pg.user@example.com', password: PASSWORD }).expect(200);
        const auth = { Authorization: `Bearer ${login.body.accessToken}` };
        const { secret } = (await request(app).post('/auth/mfa/totp/setup').set(auth).expect(200)).body;
        const code = (o) => hotp(base32Decode(secret), timeStep() + o);
        // Keep the exact code used here: recomputing it later can land in the next 30-second
        // window, which gives a fresh, valid code instead of a replay.
        const usedCode = code(0);
        const confirm = await request(app).post('/auth/mfa/totp/confirm').set(auth).send({ code: usedCode });
        assert.equal(confirm.status, 200, JSON.stringify(confirm.body));
        const challenge = await request(app).post('/auth/login').send({ email: 'pg.user@example.com', password: PASSWORD });
        assert.equal(challenge.body.mfaRequired, true);
        await request(app).post('/auth/mfa/verify').send({ mfaToken: challenge.body.mfaToken, code: usedCode }).expect(401);
        const ok = await request(app).post('/auth/mfa/verify').send({ mfaToken: challenge.body.mfaToken, recoveryCode: confirm.body.recoveryCodes[3] });
        assert.equal(ok.status, 200, JSON.stringify(ok.body));
        assert.equal(ok.body.recoveryCodesRemaining, 9);
    });

    await t.test('password reset ends sessions', async () => {
        await request(app).post('/auth/forgot-password').send({ email: 'pg.user@example.com' }).expect(200);
        const token = new URL(sent.at(-1).resetUrl).searchParams.get('token');
        await request(app).post('/auth/reset-password').send({ token, password: 'another long passphrase' }).expect(200);
        const { rows } = await pool.query(
            'SELECT count(*)::int AS n FROM refresh_tokens t JOIN users u ON u.id = t.user_id WHERE u.email = $1 AND t.revoked_at IS NULL',
            ['pg.user@example.com'],
        );
        assert.equal(rows[0].n, 0);
    });

    await t.test('sign-up stores the date of birth and the consent given', async () => {
        const year = new Date().getUTCFullYear();
        const res = await request(app).post('/auth/register').send({
            email: 'pg.teen@example.com', password: PASSWORD, birth_date: `${year - 15}-03-04`, accept_terms: true, marketing_opt_in: true,
        });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        const { rows: [user] } = await pool.query('SELECT age_status, birth_date::text AS birth FROM users WHERE id = $1', [res.body.user.id]);
        assert.deepEqual(user, { age_status: 'minor_pending', birth: `${year - 15}-03-04` });
        const { rows } = await pool.query('SELECT purpose, granted, version FROM consent_records WHERE user_id = $1 ORDER BY recorded_at', [res.body.user.id]);
        assert.deepEqual(rows.map((r) => r.purpose), ['terms', 'privacy', 'marketing_email']);
        assert.equal(rows[0].version, '2026-12-15');
        // Consent history cannot be rewritten, but goes with the account when it is removed
        await assert.rejects(pool.query('UPDATE consent_records SET granted = false WHERE user_id = $1', [res.body.user.id]));
        await pool.query('DELETE FROM users WHERE id = $1', [res.body.user.id]);
        const { rows: left } = await pool.query('SELECT count(*)::int AS n FROM consent_records WHERE user_id = $1', [res.body.user.id]);
        assert.equal(left[0].n, 0);
    });

    await t.test('audit events were written', async () => {
        const { rows } = await pool.query('SELECT DISTINCT action FROM audit_logs');
        const actions = rows.map((r) => r.action);
        for (const a of ['auth.registered', 'auth.login_succeeded', 'auth.refresh_reuse_detected', 'auth.account_locked', 'auth.mfa_enabled', 'auth.password_reset']) {
            assert.ok(actions.includes(a), `missing ${a}`);
        }
    });
});
