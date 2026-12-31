const test = require('node:test');
const assert = require('node:assert/strict');

const email = require('../utils/email');

function withEnv(vars, fn) {
    const saved = {};
    for (const k of Object.keys(vars)) {
        saved[k] = process.env[k];
        if (vars[k] === undefined) delete process.env[k];
        else process.env[k] = vars[k];
    }
    return Promise.resolve()
        .then(fn)
        .finally(() => {
            for (const k of Object.keys(saved)) {
                if (saved[k] === undefined) delete process.env[k];
                else process.env[k] = saved[k];
            }
        });
}

test('outside production with no SMTP_HOST, emails are logged to the console instead of sent', async () => {
    await withEnv({ NODE_ENV: 'development', SMTP_HOST: undefined }, async () => {
        assert.equal(email.shouldLogInsteadOfSend(), true);
        const lines = [];
        const orig = console.log;
        console.log = (...args) => lines.push(args.join(' '));
        try {
            await email.sendVerificationEmail('dev@example.com', { name: 'Dev', code: '123456', appName: 'Test' });
            await email.sendPasswordResetEmail('dev@example.com', {
                name: 'Dev',
                resetUrl: 'http://localhost:3000/reset?token=abc',
                appName: 'Test',
            });
        } finally {
            console.log = orig;
        }
        const out = lines.join('\n');
        assert.match(out, /dev@example\.com/);
        assert.match(out, /123456/);
        assert.match(out, /http:\/\/localhost:3000\/reset\?token=abc/);
    });
});

test('production never falls back to console logging', async () => {
    await withEnv({ NODE_ENV: 'production', SMTP_HOST: undefined }, () => {
        assert.equal(email.shouldLogInsteadOfSend(), false);
    });
    await withEnv({ NODE_ENV: 'development', SMTP_HOST: 'smtp.local' }, () => {
        assert.equal(email.shouldLogInsteadOfSend(), false);
    });
});

test('placeholder .invalid addresses are skipped without logging', async () => {
    await withEnv({ NODE_ENV: 'development', SMTP_HOST: undefined }, async () => {
        const lines = [];
        const orig = console.log;
        console.log = (...args) => lines.push(args.join(' '));
        try {
            await email.sendWelcomeEmail('lti-user@lms.invalid', { name: 'x' });
        } finally {
            console.log = orig;
        }
        assert.equal(lines.length, 0);
    });
});
