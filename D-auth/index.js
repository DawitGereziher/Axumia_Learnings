/**
 * D-auth — Public Module Entrypoint
 *
 * Usage inside NestJS / Express:
 *
 *   const { AuthManager, PgAdapter, GooglePlugin, middleware } = require('../D-auth');
 *
 *   const dAuth = new AuthManager({
 *     adapter: new PgAdapter(createPool()),
 *     plugins: [new GooglePlugin({ ... })],
 *     appName: 'Ethio Learn',
 *   });
 *
 *   // In Express / NestJS main.ts:
 *   app.use('/auth', dAuth.router);
 *
 *   // Protecting routes:
 *   router.get('/private', middleware.checkJwt, middleware.checkRole(['instructor']), handler);
 *
 *   // Validating tokens in another service that holds the signing key (stateless, no revocation check):
 *   const { verifyAccessToken } = require('../D-auth').utils;
 *   const claims = verifyAccessToken(token); // { sub, email, role, sid, tv, amr, ... } or null
 */

const { AuthManager }          = require('./core/AuthManager');
const BaseAdapter              = require('./core/BaseAdapter');
const BasePlugin               = require('./plugins/BasePlugin');
const PgAdapter                = require('./adapters/PgAdapter');
const GooglePlugin             = require('./plugins/GooglePlugin');
const FacebookPlugin           = require('./plugins/FacebookPlugin');
const ApplePlugin              = require('./plugins/ApplePlugin');
const MicrosoftPlugin          = require('./plugins/MicrosoftPlugin');
const checkJwt                 = require('./middleware/checkJwt');
const checkRole                = require('./middleware/checkRole');
const requireEmailVerified     = require('./middleware/requireEmailVerified');
const jwt                      = require('./utils/jwt');
const { createRateLimitBypass }      = require('./utils/rateLimitBypass');
const { createPool }           = require('./config/db');
const accessToken              = require('./core/accessToken');
const { MemoryOAuthCodeStore, RedisOAuthCodeStore } = require('./core/oauthCodeStore');
const cookies                  = require('./utils/cookies');
const csrf                     = require('./utils/csrf');
const passwordPolicy           = require('./utils/passwordPolicy');

module.exports = {
    // Core classes
    AuthManager,
    BaseAdapter,
    BasePlugin,

    // Adapters
    PgAdapter,

    // Plugins
    GooglePlugin,
    FacebookPlugin,
    ApplePlugin,
    MicrosoftPlugin,

    // Middleware (use directly in Express/NestJS routes)
    middleware: {
        checkJwt,
        checkRole,
        requireEmailVerified,
    },

    // OAuth hand-off stores
    MemoryOAuthCodeStore,
    RedisOAuthCodeStore,

    // Building blocks for consumer apps (the API guard uses these)
    accessToken,
    cookies,
    csrf,
    passwordPolicy,

    utils: {
        verifyAccessToken: jwt.verifyAccessToken,
        verifyToken: jwt.verifyToken,
        ISSUER: jwt.ISSUER,
        AUDIENCE: jwt.AUDIENCE,
        createRateLimitBypass,
    },

    // pg pool factory (optional; consumers usually pass their own pool)
    createPool,
};
