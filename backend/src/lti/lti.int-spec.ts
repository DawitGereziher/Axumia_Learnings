/**
 * LTI 1.3 launch, licensing and grade passback against a real PostgreSQL database (phase 5).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 *
 * A fake platform signs id_tokens with its own RSA key. Skipped when the variable is unset.
 */
import { ConfigService } from '@nestjs/config';
import { generateKeyPairSync, randomUUID, KeyObject } from 'crypto';
import type { Request, Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../identity/audit.service';
import { ExternalSessionBridge } from '../identity/external-session.bridge';
import { signRs256 } from '../common/jws';
import { CLAIM, SCOPE } from './lti.constants';
import { LtiKeysService } from './lti-keys.service';
import { PlatformKeysService } from './platform-keys.service';
import { LtiLicenceService } from './lti-licence.service';
import { LtiLaunchService } from './lti-launch.service';
import { LtiScoresService } from './lti-scores.service';
import { LtiServicesClient } from './lti-services.service';
import { learningEventsForTests } from '../integrations/testing';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const API = 'https://api.example.test';
const LAUNCH = `${API}/lti/launch`;

class FakePlatformKeys extends PlatformKeysService {
  constructor(private readonly key: KeyObject) {
    super();
  }
  override keyFor(_url: string, kid: string): Promise<KeyObject | null> {
    return Promise.resolve(kid === 'lms-key-1' ? this.key : null);
  }
}

function fakeRes() {
  const cookies: Record<string, string> = {};
  const res = {
    cookie: (name: string, value: string) => {
      cookies[name] = value;
      return res;
    },
    clearCookie: () => res,
  };
  return { res: res as unknown as Response, cookies };
}

const fakeReq = (cookies: Record<string, string> = {}) =>
  ({
    headers: {
      cookie: Object.entries(cookies)
        .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
        .join('; '),
      'user-agent': 'jest',
    },
    ip: '127.0.0.1',
  }) as unknown as Request;

suite('LTI 1.3 (database)', () => {
  let prisma: PrismaService;
  let launch: LtiLaunchService;
  let licences: LtiLicenceService;
  let scores: LtiScoresService;
  const posted: { lineitem: string; score: Record<string, unknown> }[] = [];
  const tag = randomUUID().slice(0, 8);
  const lms = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const issuer = `https://lms-${tag}.example.edu`;
  let platformId: string;
  let courseId: string;
  let lessonId: string;
  let otherCourseId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const config = new ConfigService({
      NODE_ENV: 'test',
      API_PUBLIC_URL: API,
      FRONTEND_URL: 'https://learn.example.test',
    });
    const keys = new LtiKeysService(config);
    licences = new LtiLicenceService(prisma);
    const bridge = new ExternalSessionBridge();
    bridge.bind((_req, _res, userId, opts) =>
      Promise.resolve({ accessToken: `session-for-${userId}`, amr: opts.amr }),
    );
    launch = new LtiLaunchService(
      prisma,
      config,
      keys,
      new FakePlatformKeys(lms.publicKey),
      bridge,
      new AuditService(prisma),
      licences,
    );
    const client = {
      postScore: (
        _p: unknown,
        lineitem: string,
        score: Record<string, unknown>,
      ) => {
        posted.push({ lineitem, score });
        return Promise.resolve();
      },
    } as unknown as LtiServicesClient;
    scores = new LtiScoresService(prisma, client);

    const instructor = await prisma.user.create({
      data: {
        id: randomUUID(),
        email: `lti-${tag}-inst@example.test`,
        role: 'instructor',
        first_name: 'Inst',
        last_name: 'Ructor',
      },
    });
    const profile = await prisma.instructorProfile.create({
      data: {
        user_id: instructor.id,
        kyc_status: 'approved',
        hourly_rate: 500,
      },
    });
    const mkCourse = async (slug: string) =>
      prisma.course.create({
        data: {
          instructor_id: profile.id,
          title: `LTI course ${slug}`,
          slug: `lti-${tag}-${slug}`,
          price: 900,
          status: 'published',
        },
      });
    const course = await mkCourse('a');
    courseId = course.id;
    otherCourseId = (await mkCourse('b')).id;
    const section = await prisma.courseSection.create({
      data: { course_id: courseId, title: 'One', position: 1 },
    });
    lessonId = (
      await prisma.courseLesson.create({
        data: {
          course_id: courseId,
          section_id: section.id,
          title: 'Reading',
          position: 1,
          content_type: 'text',
        },
      })
    ).id;

    const platform = await prisma.ltiPlatform.create({
      data: {
        name: `Test LMS ${tag}`,
        issuer,
        client_id: 'axumia-tool',
        auth_login_url: `${issuer}/auth`,
        auth_token_url: `${issuer}/token`,
        jwks_url: `${issuer}/jwks`,
        deployments: { create: { deployment_id: 'dep-1' } },
        courses: { create: { course_id: courseId } },
      },
    });
    platformId = platform.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  /** Runs the OIDC login, then posts an id_token the fake LMS signed. */
  async function runLaunch(opts: {
    sub: string;
    claims?: Record<string, unknown>;
    sendCookie?: boolean;
    kid?: string;
  }) {
    const login = fakeRes();
    const redirect = await launch.login(
      {
        iss: issuer,
        login_hint: opts.sub,
        target_link_uri: LAUNCH,
        lti_deployment_id: 'dep-1',
      },
      login.res,
    );
    const auth = new URL(redirect);
    expect(auth.origin + auth.pathname).toBe(`${issuer}/auth`);
    expect(auth.searchParams.get('redirect_uri')).toBe(LAUNCH);
    const state = auth.searchParams.get('state')!;
    const nonce = auth.searchParams.get('nonce')!;
    const now = Math.floor(Date.now() / 1000);
    const idToken = signRs256(
      {
        iss: issuer,
        aud: 'axumia-tool',
        sub: opts.sub,
        iat: now,
        exp: now + 300,
        nonce,
        given_name: 'Selam',
        family_name: 'Tesfaye',
        email: 'someone@real.example',
        [CLAIM.version]: '1.3.0',
        [CLAIM.messageType]: 'LtiResourceLinkRequest',
        [CLAIM.deploymentId]: 'dep-1',
        [CLAIM.targetLinkUri]: LAUNCH,
        [CLAIM.resourceLink]: { id: `rl-${tag}`, title: 'Week 1 reading' },
        [CLAIM.roles]: [
          'http://purl.imsglobal.org/vocab/lis/v2/membership#Learner',
        ],
        [CLAIM.context]: { id: `ctx-${tag}`, title: 'Biology', label: 'BIO' },
        [CLAIM.custom]: {
          axumia_course_id: courseId,
          axumia_lesson_id: lessonId,
        },
        [CLAIM.ags]: {
          scope: [SCOPE.lineItem, SCOPE.score],
          lineitem: `${issuer}/lineitems/7?type=1`,
          lineitems: `${issuer}/lineitems`,
        },
        ...opts.claims,
      },
      lms.privateKey,
      { kid: opts.kid ?? 'lms-key-1' },
    );
    const req = fakeReq(opts.sendCookie === false ? {} : login.cookies);
    return {
      state,
      idToken,
      req,
      location: () =>
        launch.launch({ id_token: idToken, state }, req, fakeRes().res),
    };
  }

  it('launches a learner into a licensed course and hands over a one-time session code', async () => {
    const sub = `learner-${tag}`;
    const { location, req } = await runLaunch({ sub });
    const to = await location();
    expect(to.startsWith('https://learn.example.test/lti/launch#code=')).toBe(
      true,
    );
    const code = decodeURIComponent(to.split('#code=')[1]);

    const link = await prisma.ltiUserLink.findUniqueOrThrow({
      where: { platform_id_sub: { platform_id: platformId, sub } },
      include: { user: true },
    });
    // Never matched or created by the LMS's email claim.
    expect(link.user.email).toBe(`lti-${link.user_id}@lti.invalid`);
    expect(link.user.first_name).toBe('Selam');

    const purchase = await prisma.coursePurchase.findUniqueOrThrow({
      where: {
        user_id_course_id: { user_id: link.user_id, course_id: courseId },
      },
    });
    expect(Number(purchase.amount_paid)).toBe(0);
    expect(purchase.access_revoked_at).toBeNull();
    expect(
      await prisma.ltiEnrollment.count({
        where: { platform_id: platformId, user_id: link.user_id },
      }),
    ).toBe(1);

    const session = await launch.exchange(code, req, fakeRes().res);
    expect(session).toMatchObject({
      accessToken: `session-for-${link.user_id}`,
      amr: ['lti'],
      target: { kind: 'resource', courseId, lessonId },
    });
    await expect(launch.exchange(code, req, fakeRes().res)).rejects.toThrow(
      'expired',
    );
  });

  it('refuses replayed state, a forged signature, an unknown key and a cookie from another login', async () => {
    const first = await runLaunch({ sub: `replay-${tag}` });
    await first.location();
    await expect(first.location()).rejects.toMatchObject({
      code: 'STATE_REUSED',
    });

    const forged = await runLaunch({ sub: `forged-${tag}` });
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const [, payload] = forged.idToken.split('.');
    const bad = signRs256(
      JSON.parse(Buffer.from(payload, 'base64url').toString()),
      other.privateKey,
      {
        kid: 'lms-key-1',
      },
    );
    await expect(
      launch.launch(
        { id_token: bad, state: forged.state },
        forged.req,
        fakeRes().res,
      ),
    ).rejects.toMatchObject({
      code: 'BAD_SIGNATURE',
    });

    const unknownKid = await runLaunch({
      sub: `kid-${tag}`,
      kid: 'rotated-away',
    });
    await expect(unknownKid.location()).rejects.toMatchObject({
      code: 'BAD_SIGNATURE',
    });

    const a = await runLaunch({ sub: `a-${tag}` });
    const b = await runLaunch({ sub: `b-${tag}` });
    // b's browser presents a's state value under b's cookie name.
    const bCookieName = (b.req.headers.cookie ?? '').split('=')[0];
    const swapped = fakeReq({ [bCookieName]: a.state });
    await expect(
      launch.launch(
        { id_token: b.idToken, state: b.state },
        swapped,
        fakeRes().res,
      ),
    ).rejects.toMatchObject({
      code: 'STATE_MISMATCH',
    });
  });

  it('allows a launch when the LMS frame blocks the state cookie, and records it as cookieless', async () => {
    const { location } = await runLaunch({
      sub: `nocookie-${tag}`,
      sendCookie: false,
    });
    const to = await location();
    const code = decodeURIComponent(to.split('#code=')[1]);
    const { createHash } = await import('crypto');
    const row = await prisma.ltiLaunchCode.findUniqueOrThrow({
      where: { code_hash: createHash('sha256').update(code).digest('hex') },
    });
    expect(row.cookieless).toBe(true);
  });

  it('refuses courses the institution has not licensed', async () => {
    const { location } = await runLaunch({
      sub: `unlicensed-${tag}`,
      claims: {
        [CLAIM.resourceLink]: { id: `rl2-${tag}` },
        [CLAIM.custom]: { axumia_course_id: otherCourseId },
      },
    });
    await expect(location()).rejects.toMatchObject({ code: 'NOT_LICENSED' });
  });

  it('queues the learner score for the gradebook and posts it in AGS format', async () => {
    const sub = `learner-${tag}`;
    const link = await prisma.ltiUserLink.findUniqueOrThrow({
      where: { platform_id_sub: { platform_id: platformId, sub } },
    });
    await prisma.lessonProgress.create({
      data: {
        purchase_id: (
          await prisma.coursePurchase.findUniqueOrThrow({
            where: {
              user_id_course_id: { user_id: link.user_id, course_id: courseId },
            },
          })
        ).id,
        lesson_id: lessonId,
        completed: true,
        completed_at: new Date(),
      },
    });
    expect(await scores.queueFor(prisma, link.user_id, courseId)).toBe(1);
    // A newer result replaces the pending one rather than sending both.
    expect(await scores.queueFor(prisma, link.user_id, courseId)).toBe(1);
    const pending = await prisma.ltiScoreOutbox.findMany({
      where: { status: 'pending', gradeLink: { user_id: link.user_id } },
    });
    expect(pending).toHaveLength(1);

    await scores.drain();
    const mine = posted.filter((p) => p.score.userId === sub);
    expect(mine).toHaveLength(1);
    expect(mine[0].lineitem).toBe(`${issuer}/lineitems/7?type=1`);
    expect(mine[0].score).toMatchObject({
      scoreGiven: 100,
      scoreMaximum: 100,
      activityProgress: 'Completed',
      gradingProgress: 'FullyGraded',
    });
    const row = await prisma.ltiScoreOutbox.findUniqueOrThrow({
      where: { id: pending[0].id },
    });
    expect(row.status).toBe('sent');
  });

  it('records xAPI statements for learning events', async () => {
    const config = new ConfigService({
      NODE_ENV: 'test',
      FRONTEND_URL: 'https://learn.example.test',
    });
    const { events } = learningEventsForTests(prisma, config);
    const link = await prisma.ltiUserLink.findUniqueOrThrow({
      where: {
        platform_id_sub: { platform_id: platformId, sub: `learner-${tag}` },
      },
    });
    const purchase = await prisma.coursePurchase.findUniqueOrThrow({
      where: {
        user_id_course_id: { user_id: link.user_id, course_id: courseId },
      },
    });
    await events.lessonCompleted({
      userId: link.user_id,
      purchaseId: purchase.id,
      lessonId,
    });
    const rows = await prisma.xapiStatement.findMany({
      where: { user_id: link.user_id },
    });
    expect(rows).toHaveLength(1);
    const s = rows[0].statement as unknown as {
      verb: { id: string };
      actor: { account: unknown };
      context: { registration: string };
    };
    expect(s.verb.id).toBe('http://adlnet.gov/expapi/verbs/completed');
    expect(s.actor.account).toEqual({
      homePage: 'https://learn.example.test',
      name: link.user_id,
    });
    expect(s.context.registration).toBe(purchase.id);
  });

  it('removes access when the licence is removed, but keeps paid purchases', async () => {
    const paidUser = await prisma.user.create({
      data: {
        id: randomUUID(),
        email: `lti-${tag}-paid@example.test`,
        role: 'student',
        first_name: 'P',
        last_name: 'Aid',
      },
    });
    await prisma.coursePurchase.create({
      data: { user_id: paidUser.id, course_id: courseId, amount_paid: 900 },
    });

    const revoked = await licences.revokeLicence(platformId, courseId);
    expect(revoked).toBeGreaterThanOrEqual(1);
    const link = await prisma.ltiUserLink.findUniqueOrThrow({
      where: {
        platform_id_sub: { platform_id: platformId, sub: `learner-${tag}` },
      },
    });
    const lti = await prisma.coursePurchase.findUniqueOrThrow({
      where: {
        user_id_course_id: { user_id: link.user_id, course_id: courseId },
      },
    });
    expect(lti.access_revoked_at).not.toBeNull();
    const paid = await prisma.coursePurchase.findUniqueOrThrow({
      where: {
        user_id_course_id: { user_id: paidUser.id, course_id: courseId },
      },
    });
    expect(paid.access_revoked_at).toBeNull();
  });
});
