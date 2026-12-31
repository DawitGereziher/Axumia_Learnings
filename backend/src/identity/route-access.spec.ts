import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { IS_PUBLIC_KEY } from './identity.decorators';

/**
 * Every route needs a session unless it is marked @Public(). This test lists the public routes, so
 * making another route public is a deliberate, reviewed change.
 */
const APPROVED_PUBLIC = [
  'GET /',
  'GET /certificates/verify/:number',
  'GET /credentials/badges/:number/verify',
  'GET /credentials/badges/:number/credential',
  'GET /credentials/profiles/:handle',
  'GET /credentials/achievements/:kind/:id',
  'GET /certificates/:number/credential',
  // Chapa's GET callback; it only makes the server ask Chapa for the real status.
  'GET /payments/webhook/chapa',
  // Opens only with a five-minute signed link issued to the certificate's owner.
  'GET /certificates/:number/pdf',
  'GET /credentials/issuer',
  'GET /credentials/jwks.json',
  'GET /credentials/achievements/:courseId',
  'GET /courses',
  'GET /courses/categories',
  'GET /courses/:slug',
  'GET /courses/:id/sections',
  'POST /courses/coupons/validate',
  'GET /courses/lessons/:lessonId/questions',
  'GET /courses/lessons/:lessonId/tracks',
  'GET /courses/lessons/:lessonId/tracks/:trackId',
  'GET /courses/lessons/:lessonId/tracks/:trackId/vtt',
  // Display names, avatars and XP only (X-07)
  'GET /gamification/leaderboard',
  'GET /leaderboards/instructors',
  'GET /leaderboards/learners',
  // The skills map is public, like the course catalogue (phase A)
  'GET /skills',
  'GET /skills/:id',
  // Phase D: Telegram's webhook and the SMS gateway check a shared secret header; the mini app
  // signs in with Telegram's signed launch data (docs/REACH.md)
  'POST /telegram/webhook',
  'POST /telegram/webapp/session',
  'POST /reach/sms/inbound',
  'GET /health',
  'GET /health/live',
  'GET /health/ready',
  'GET /help-requests',
  // Newsletter sign-up (rate-limited, same answer for every address) and unsubscribe by emailed token
  'POST /newsletter/subscribe',
  'POST /newsletter/unsubscribe',
  'POST /notifications/unsubscribe',
  // HLS playlists of lesson videos; the signed token in the path is the check (part 17)
  'GET /content/hls/:lessonId/:token/master.m3u8',
  'GET /content/hls/:lessonId/:token/saver-:mode.m3u8',
  'GET /content/hls/:lessonId/:token/:variant/index.m3u8',
  // LTI 1.3: the platform's browser calls these before any Axumia session exists (phase 5)
  'ALL /lti/login',
  'POST /lti/launch',
  'GET /lti/jwks',
  'POST /lti/session',
  // Course package content host (phase 5): each request is tied to one launch by the token in its
  // path or the cmi5 auth token, and only answers on CONTENT_ORIGIN.
  'GET /content/p/:token/__axumia/scorm.html',
  'POST /content/p/:token/__axumia/commit',
  'POST /content/p/:token/__axumia/fetch',
  'GET /content/p/:token/*path',
  'GET /content/lrs/about',
  'ALL /content/lrs/statements',
  'ALL /content/lrs/activities/state',
  'ALL /content/lrs/agents/profile',
  'POST /payments/webhook/chapa',
  // A parent or guardian answers from the emailed link; the token in the path is the credential (phase 7)
  'GET /privacy/guardian/:token',
  'POST /privacy/guardian/:token',
  // An organisation invitation explains itself before sign-in (part 33)
  'POST /organisations/invites/preview',
  // Single sign-on with an organisation's own identity provider (phase G): before any session
  'POST /sso/lookup',
  'POST /sso/start',
  'GET /sso/callback',
  'POST /sso/exchange',
  // SCIM 2.0: the organisation's directory token is checked by the endpoint itself (phase G)
  'GET /scim/v2/ServiceProviderConfig',
  'GET /scim/v2/Users',
  'GET /scim/v2/Users/:id',
  'POST /scim/v2/Users',
  'PUT /scim/v2/Users/:id',
  'ALL /scim/v2/Users/:id',
  // Features switched on for everyone, for pages shown before sign-in (phase H)
  'GET /flags/public',
  // Crash reports from the web and phone apps; a crash can happen before sign-in (part 7)
  'POST /telemetry/client-errors',
  'GET /resources',
  'GET /reviews/sessions/booking/:bookingId',
  'GET /reviews/sessions/help/:helpSessionId',
  'GET /reviews/course/:courseId',
  'GET /reviews/course/:courseId/stats',
  'GET /reviews/:reviewId/comments',
  'GET /users/instructors',
  'GET /users/instructors/:profileId/public',
  'GET /users/instructors/:id',
  'GET /users/instructors/:profileId/follow-status',
  'GET /session-monitoring/zoom/callback',
  'GET /session-monitoring/google/callback',
  'POST /webhooks/google',
  'POST /webhooks/zoom',
].sort();

function controllerFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return controllerFiles(p);
    return e.name.endsWith('.controller.ts') ? [p] : [];
  });
}

function join(...parts: string[]) {
  const p = parts
    .flatMap((x) => x.split('/'))
    .filter(Boolean)
    .join('/');
  return '/' + p;
}

describe('route access', () => {
  it('only the approved routes are public', () => {
    const found: string[] = [];
    for (const file of controllerFiles(path.join(__dirname, '..'))) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(file) as Record<string, unknown>;
      for (const exported of Object.values(mod)) {
        if (typeof exported !== 'function') continue;
        const base = Reflect.getMetadata(PATH_METADATA, exported) as
          string | undefined;
        if (base === undefined) continue;
        const classPublic =
          Reflect.getMetadata(IS_PUBLIC_KEY, exported) === true;
        const proto = (exported as { prototype: Record<string, unknown> })
          .prototype;
        for (const name of Object.getOwnPropertyNames(proto)) {
          const handler = proto[name];
          if (typeof handler !== 'function') continue;
          const routePath = Reflect.getMetadata(PATH_METADATA, handler) as
            string | undefined;
          const method = Reflect.getMetadata(METHOD_METADATA, handler) as
            RequestMethod | undefined;
          if (routePath === undefined || method === undefined) continue;
          const isPublic =
            classPublic || Reflect.getMetadata(IS_PUBLIC_KEY, handler) === true;
          if (isPublic)
            found.push(`${RequestMethod[method]} ${join(base, routePath)}`);
        }
      }
    }
    expect(found.sort()).toEqual(APPROVED_PUBLIC);
  });
});
