import * as dotenv from 'dotenv';
dotenv.config();

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { Logger, ValidationPipe } from '@nestjs/common';
import { SwaggerModule, OpenAPIObject } from '@nestjs/swagger';
import {
  applyGlobalPrefix,
  buildOpenApiDocument,
  CONTRACT_VERSION,
  openApiJson,
} from './openapi/openapi';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ConfigService } from '@nestjs/config';
import IORedis from 'ioredis';
import { buildRedisConnection } from './config/redis.config';
import { parseTrustProxy } from './config/env.validation';
import { ExternalSessionBridge } from './identity/external-session.bridge';

// D-auth module
import {
  AuthManager,
  PgAdapter,
  GooglePlugin,
  FacebookPlugin,
  MicrosoftPlugin,
  ApplePlugin,
  RedisOAuthCodeStore,
} from '../../D-auth';
import { createRateLimitBypass } from '../../D-auth/utils/rateLimitBypass';
import { Pool } from 'pg';
import { frontendOrigins } from './config/frontend-url';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { QUEUE_NOTIFICATIONS, JOB_WELCOME } from './queue/queue.constants';
import {
  AppLogger,
  loggerOptionsFromEnv,
  routeConsoleTo,
} from './observability/app-logger';
import { httpObservability } from './observability/http-observability';
import { appMetrics, metricsHandler } from './observability/metrics';
import {
  flushErrorReports,
  initErrorReporting,
  reportError,
} from './observability/error-reporter';
import { QueueMetricsService } from './observability/observability.module';

// ── Logging and error tracking (docs/operations/OBSERVABILITY.md) ─────────────
// Set up before Nest starts so that boot errors are logged and reported too.
const loggerOptions = loggerOptionsFromEnv();
const appLogger = new AppLogger(loggerOptions);
if (loggerOptions.format === 'json') routeConsoleTo(appLogger);
initErrorReporting();

process.on('unhandledRejection', (reason) => {
  appLogger.error(
    `Unhandled promise rejection: ${reason instanceof Error ? reason.message : String(reason)}`,
    reason instanceof Error ? reason.stack : undefined,
    'Process',
  );
  reportError(reason, { source: 'process' });
});
process.on('uncaughtException', (error) => {
  appLogger.fatal(
    `Uncaught exception: ${error.message}`,
    error.stack,
    'Process',
  );
  reportError(error, { source: 'process' });
  void flushErrorReports().finally(() => process.exit(1));
});

async function bootstrap() {
  // Environment is validated by ConfigModule (see config/env.validation.ts) during
  // NestFactory.create: in production the process refuses to start with missing or
  // placeholder secrets instead of patching in development values.

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    logger: appLogger,
  });
  app.enableShutdownHooks();
  // Directories (Entra ID, Okta) send SCIM requests as application/scim+json (phase G). Nest
  // skips its own JSON parser once one is registered, so this one reads both types, with the
  // default size limit.
  app.useBodyParser('json', {
    type: ['application/json', 'application/scim+json'],
  });
  const config = app.get(ConfigService);

  // Behind a load balancer the visitor's address is in X-Forwarded-For. TRUST_PROXY says how many
  // proxies to trust, so rate limits and audit records use the real client address.
  app.set('trust proxy', parseTrustProxy(config.get<string>('TRUST_PROXY')));

  // ── Observability ───────────────────────────────────────────────────────────
  // Request ID, access log and request metrics come first so they cover every route,
  // D-auth's included. /metrics is for Prometheus (METRICS_TOKEN; off in production without it).
  appMetrics.enableProcessMetrics();
  app.use(httpObservability(appLogger, appMetrics));
  const queueMetrics = app.get(QueueMetricsService);
  app.use(
    '/metrics',
    metricsHandler(appMetrics, () => queueMetrics.refresh()),
  );
  process.on('SIGTERM', () => void flushErrorReports());

  // ── Security ────────────────────────────────────────────────────────────────
  app.use(helmet());
  // The content host serves uploaded course packages, which run their own scripts. It answers
  // only /content requests, so a package can never reach the API through its own host.
  const contentOrigin = config.get<string>('CONTENT_ORIGIN');
  if (contentOrigin) {
    const contentHost = new URL(contentOrigin).hostname;
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.hostname === contentHost && !req.path.startsWith('/content/')) {
        res.status(404).end();
        return;
      }
      next();
    });
  }
  app.use(compression());
  const allowedOrigins = frontendOrigins(process.env.FRONTEND_URL);
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'X-Auth-Delivery',
      'X-Request-Id',
    ],
    // Lets the web app name downloads (certificates, QTI exports) as the API does, and show
    // the request ID next to an error so support can find the matching log lines.
    exposedHeaders: ['Content-Disposition', 'X-Request-Id'],
  });

  // ── Rate limiting ────────────────────────────────────────────────────────────
  // Off unless INTERNAL_TEST_KEY is configured for a test run; never active in production.
  const shouldSkipRateLimit = createRateLimitBypass(process.env);

  // POST /auth/login: 5 requests per minute per IP
  app.use(
    '/auth/login',
    rateLimit({
      windowMs: 60 * 1000,
      max: 5,
      skip: (req) => shouldSkipRateLimit(req),
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'Too many requests, please try again in 60 seconds',
      },
    }),
  );
  // POST /auth/register: 10 requests per minute per IP
  app.use(
    '/auth/register',
    rateLimit({
      windowMs: 60 * 1000,
      max: 10,
      skip: (req) => shouldSkipRateLimit(req),
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'Too many requests, please try again in 60 seconds',
      },
    }),
  );
  // All other Auth endpoints: 20 requests per minute per IP
  app.use(
    '/auth',
    rateLimit({
      windowMs: 60 * 1000,
      max: 20,
      skip: (req) => shouldSkipRateLimit(req),
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'Too many requests, please try again in 60 seconds',
      },
    }),
  );
  // Payment initiation endpoints: 10 requests per minute per IP
  // Mount on /api/payments to match global prefix, while skipping server-to-server webhook callbacks
  app.use(
    '/api/payments',
    rateLimit({
      windowMs: 60 * 1000,
      max: 10,
      skip: (req) =>
        req.originalUrl.includes('/webhook/chapa') || shouldSkipRateLimit(req),
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'Too many payment requests, please try again in 60 seconds',
      },
    }),
  );

  // ── Validation & Global Prefix ──────────────────────────────────────────────
  applyGlobalPrefix(app);
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // ── D-auth: Mount auth routes at /auth ──────────────────────────────────────
  const pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5, // D-auth gets max 5 connections; rest reserved for Prisma
  });

  // Gracefully close pgPool on shutdown
  const closePool = async () => {
    try {
      await pgPool.end();
    } catch {
      // ignore on exit
    }
  };
  process.on('SIGINT', () => void closePool());
  process.on('SIGTERM', () => void closePool());

  // Social sign-in: each provider is mounted only when its settings exist (docs/SIGN_IN_SETUP.md).
  // The address the provider sends people back to is <PROVIDER>_CALLBACK_URL, otherwise
  // API_PUBLIC_URL (or localhost in development) + /auth/<provider>/callback.
  const callbackUrl = (provider: string) =>
    process.env[`${provider.toUpperCase()}_CALLBACK_URL`] ||
    `${(
      process.env.API_PUBLIC_URL ||
      `http://localhost:${process.env.PORT || 3000}`
    ).replace(/\/+$/, '')}/auth/${provider}/callback`;
  const plugins: any[] = [];
  const googleClientId = process.env.GOOGLE_CLIENT_ID;
  if (googleClientId && !googleClientId.includes('mock')) {
    plugins.push(
      new GooglePlugin({
        clientID: googleClientId,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
        callbackURL: callbackUrl('google'),
      }),
    );
  }

  const fbClientId = process.env.FACEBOOK_CLIENT_ID;
  if (fbClientId && !fbClientId.includes('mock')) {
    plugins.push(
      new FacebookPlugin({
        clientID: fbClientId,
        clientSecret: process.env.FACEBOOK_CLIENT_SECRET || '',
        callbackURL: callbackUrl('facebook'),
      }),
    );
  }

  const msClientId = process.env.MICROSOFT_CLIENT_ID;
  if (msClientId && process.env.MICROSOFT_CLIENT_SECRET) {
    plugins.push(
      new MicrosoftPlugin({
        clientID: msClientId,
        clientSecret: process.env.MICROSOFT_CLIENT_SECRET,
        tenant: process.env.MICROSOFT_TENANT_ID || 'common',
        callbackURL: callbackUrl('microsoft'),
      }),
    );
  }

  // Apple: the Services ID, team ID, key ID and the .p8 key (PEM, \n escapes allowed).
  const appleSettings = [
    'APPLE_CLIENT_ID',
    'APPLE_TEAM_ID',
    'APPLE_KEY_ID',
    'APPLE_PRIVATE_KEY',
  ];
  if (appleSettings.every((key) => process.env[key])) {
    plugins.push(
      new ApplePlugin({
        clientID: process.env.APPLE_CLIENT_ID,
        teamID: process.env.APPLE_TEAM_ID,
        keyID: process.env.APPLE_KEY_ID,
        privateKey: process.env.APPLE_PRIVATE_KEY,
        callbackURL: callbackUrl('apple'),
      }),
    );
  } else if (appleSettings.some((key) => process.env[key])) {
    new Logger('SocialSignIn').warn(
      `Apple sign-in is off: set all of ${appleSettings.join(', ')}`,
    );
  }

  // One-time social sign-in codes live in Redis so any replica can redeem them.
  const oauthRedis = new IORedis({
    ...buildRedisConnection(config),
    maxRetriesPerRequest: 2,
  });
  process.on('SIGTERM', () => void oauthRedis.quit().catch(() => undefined));

  // New accounts get the welcome email through the notifications queue (X-05).
  const notificationsQueue = app.get<Queue>(
    getQueueToken(QUEUE_NOTIFICATIONS),
    { strict: false },
  );
  const welcomeLogger = new Logger('WelcomeEmail');

  const dAuth = new AuthManager({
    adapter: new PgAdapter(pgPool),
    onRegistered: async (user: {
      id: string;
      email: string;
      first_name: string | null;
    }) => {
      try {
        await notificationsQueue.add(JOB_WELCOME, {
          email: user.email,
          name: user.first_name || '',
          userId: user.id,
        });
      } catch (err) {
        welcomeLogger.warn(
          `Could not queue welcome email: ${(err as Error).message}`,
        );
      }
    },
    plugins,
    appName: 'Axumia Learnings',
    jwt: { accessTokenExpiry: '15m' },
    codeStore: new RedisOAuthCodeStore(oauthRedis),
    cors: {
      origin: allowedOrigins,
      credentials: true,
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Token',
        'X-Auth-Delivery',
        'X-Request-Id',
      ],
    },
  });

  // Mount D-auth router — handles all /auth/* endpoints
  app.use('/auth', dAuth.router);
  app
    .get(ExternalSessionBridge)
    .bind((req, res, userId, opts) =>
      dAuth.issueExternalSession(req, res, userId, opts),
    );

  // ── API contract ────────────────────────────────────────────────────────────
  // The OpenAPI 3.1 document is public in every environment (phase 5, I-05); the
  // Swagger UI page only outside production.
  const contract = buildOpenApiDocument(
    app,
    config.get<string>('API_CONTRACT_VERSION') || CONTRACT_VERSION,
  );
  const contractJson = openApiJson(contract);
  app.use(
    '/api/openapi.json',
    (req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path !== '/') return next();
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.type('application/json').send(contractJson);
    },
  );
  if (process.env.NODE_ENV !== 'production') {
    SwaggerModule.setup('api/docs', app, contract as unknown as OpenAPIObject);
  }

  const port = process.env.PORT || 3000;
  await app.listen(port);
  new Logger('Bootstrap').log(
    `API listening on port ${port} (contract /api/openapi.json, auth /auth, metrics /metrics)`,
  );
}

bootstrap().catch((error: unknown) => {
  appLogger.fatal(
    `API failed to start: ${error instanceof Error ? error.message : String(error)}`,
    error instanceof Error ? error.stack : undefined,
    'Bootstrap',
  );
  reportError(error, { source: 'process' });
  void flushErrorReports().finally(() => process.exit(1));
});
