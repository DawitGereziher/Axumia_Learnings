/**
 * SCORM and cmi5 packages against a real PostgreSQL database (phase 5): import, launch, the
 * SCORM commit and the cmi5 record store, and lesson completion.
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { LearningGateService } from '../learning/learning-gate.service';
import { CourseVersionsService } from '../learning/course-versions.service';
import { EnrollmentService } from '../courses/enrollment.service';
import { CouponsService } from '../finance/coupons/coupons.service';
import { learningEventsForTests } from '../integrations/testing';
import { PackageStoreService } from './package-store.service';
import { PackagesService } from './packages.service';
import { Cmi5LrsService, LrsError } from './cmi5-lrs.service';
import { makeZip } from './testing/zip-writer';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const SCORM12 = `<manifest identifier="m"><metadata><schemaversion>1.2</schemaversion></metadata>
<organizations default="o"><organization identifier="o"><title>T</title>
<item identifier="i" identifierref="r"><title>Fire safety</title></item></organization></organizations>
<resources><resource identifier="r" href="index.html"/></resources></manifest>`;
const CMI5 = `<courseStructure><course id="https://ex.org/c"><title><langstring lang="en">C</langstring></title></course>
<au id="https://ex.org/au/1" moveOn="CompletedAndPassed" masteryScore="0.8"><title><langstring lang="en">Unit</langstring></title><url>au/index.html</url></au></courseStructure>`;

suite('course packages (database)', () => {
  let prisma: PrismaService;
  let packages: PackagesService;
  let lrs: Cmi5LrsService;
  const tag = randomUUID().slice(0, 8);
  const dir = mkdtempSync(join(tmpdir(), 'pkg-int-'));
  let instructor: string;
  let student: string;
  let outsider: string;
  let courseId: string;
  const lesson: Record<string, string> = {};
  const HOME = 'https://learn.example.test';

  const zip = (name: string, entries: Parameters<typeof makeZip>[0]) => {
    const p = join(dir, name);
    writeFileSync(p, makeZip(entries));
    return p;
  };
  const progressOf = async (user: string, lessonId: string) => {
    const purchase = await prisma.coursePurchase.findUniqueOrThrow({
      where: { user_id_course_id: { user_id: user, course_id: courseId } },
    });
    return prisma.lessonProgress.findUnique({
      where: {
        purchase_id_lesson_id: {
          purchase_id: purchase.id,
          lesson_id: lessonId,
        },
      },
    });
  };
  const tokenOf = (launchUrl: string) =>
    new URL(launchUrl).pathname.split('/')[3];

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const config = new ConfigService({
      NODE_ENV: 'test',
      API_PUBLIC_URL: 'https://api.example.test',
      FRONTEND_URL: HOME,
      CONTENT_ORIGIN: 'https://content.example.test',
      PACKAGE_LOCAL_DIR: join(dir, 'store'),
    });
    const gate = new LearningGateService(prisma);
    const { events, xapi } = learningEventsForTests(prisma, config);
    const enrollment = new EnrollmentService(
      prisma,
      new CouponsService(prisma),
      new CourseVersionsService(prisma),
      gate,
      events,
    );
    const store = new PackageStoreService(new StorageService(config), config);
    packages = new PackagesService(
      prisma,
      config,
      store,
      enrollment,
      gate,
      xapi,
    );
    lrs = new Cmi5LrsService(prisma, packages, enrollment, xapi);

    const mkUser = async (role: string) =>
      (
        await prisma.user.create({
          data: {
            id: randomUUID(),
            email: `pkg-${tag}-${role}-${randomUUID().slice(0, 6)}@example.test`,
            role,
            first_name: 'Hana',
            last_name: role,
          },
        })
      ).id;
    instructor = await mkUser('instructor');
    student = await mkUser('student');
    outsider = await mkUser('student');
    const profile = await prisma.instructorProfile.create({
      data: { user_id: instructor, kyc_status: 'approved', hourly_rate: 500 },
    });
    courseId = (
      await prisma.course.create({
        data: {
          instructor_id: profile.id,
          title: `Packages ${tag}`,
          slug: `packages-${tag}`,
          price: 0,
          status: 'published',
        },
      })
    ).id;
    const section = await prisma.courseSection.create({
      data: { course_id: courseId, title: 'One', position: 1 },
    });
    for (const [key, position] of [
      ['scorm', 1],
      ['cmi5', 2],
      ['bad', 3],
    ] as const) {
      lesson[key] = (
        await prisma.courseLesson.create({
          data: {
            course_id: courseId,
            section_id: section.id,
            title: key,
            position,
            content_type: 'text',
          },
        })
      ).id;
    }
    await prisma.coursePurchase.create({
      data: { user_id: student, course_id: courseId, amount_paid: 0 },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('refuses imports by anyone but the instructor, and zips that are not packages', async () => {
    const good = zip('g.zip', [
      { name: 'imsmanifest.xml', data: SCORM12 },
      { name: 'index.html', data: '<p>hi</p>' },
    ]);
    await expect(
      packages.importPackage(student, lesson.scorm, good),
    ).rejects.toThrow('Only the course instructor');
    const missing = zip('m.zip', [{ name: 'imsmanifest.xml', data: SCORM12 }]);
    await expect(
      packages.importPackage(instructor, lesson.bad, missing),
    ).rejects.toMatchObject({
      response: { code: 'PACKAGE_LAUNCH_FILE_MISSING' },
    });
    const nested = zip('n.zip', [
      { name: 'course/imsmanifest.xml', data: SCORM12 },
      { name: 'course/index.html', data: 'x' },
    ]);
    await expect(
      packages.importPackage(instructor, lesson.bad, nested),
    ).rejects.toMatchObject({
      response: { code: 'PACKAGE_NO_MANIFEST' },
    });
    const l = await prisma.courseLesson.findUniqueOrThrow({
      where: { id: lesson.bad },
    });
    expect(l.content_type).toBe('text');
  });

  it('imports a SCORM 1.2 package, serves its files and completes the lesson from the SCO', async () => {
    const p = zip('s.zip', [
      { name: 'imsmanifest.xml', data: SCORM12 },
      { name: 'index.html', data: '<p>Fire safety</p>' },
      { name: 'media/clip.txt', data: '0123456789' },
    ]);
    const imported = await packages.importPackage(instructor, lesson.scorm, p);
    expect(imported).toMatchObject({
      kind: 'scorm12',
      title: 'Fire safety',
      fileCount: 3,
    });
    const l = await prisma.courseLesson.findUniqueOrThrow({
      where: { id: lesson.scorm },
    });
    expect(l).toMatchObject({
      content_type: 'package',
      package_id: imported.id,
      requires_progress: true,
    });

    await expect(packages.launch(outsider, lesson.scorm)).rejects.toThrow(
      'Not enrolled',
    );
    const launched = await packages.launch(student, lesson.scorm);
    expect(launched.url).toMatch(
      /^https:\/\/content\.example\.test\/content\/p\/[\w-]+\/__axumia\/scorm\.html$/,
    );
    const launch = await packages.resolveToken(tokenOf(launched.url));

    const file = await packages.file(
      launch,
      ['media', 'clip.txt'],
      'bytes=2-4',
    );
    const chunks: Buffer[] = [];
    for await (const c of file!.body) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('234');
    expect(file!.contentRange).toBe('bytes 2-4/10');
    await expect(
      Promise.resolve().then(() =>
        packages.file(launch, ['..', 'x'], undefined),
      ),
    ).rejects.toThrow();

    const start = await packages.scormStart(launch);
    expect(start.values).toMatchObject({
      'cmi.core.student_id': student,
      'cmi.core.entry': 'ab-initio',
      'cmi.core.lesson_status': 'not attempted',
    });

    expect(
      await packages.scormCommit(launch, {
        values: {
          'cmi.core.lesson_status': 'incomplete',
          'cmi.suspend_data': 'page=3',
          'cmi.core.student_id': 'forged',
        },
      }),
    ).toEqual({ ok: true, done: false });
    expect((await progressOf(student, lesson.scorm))?.completed ?? false).toBe(
      false,
    );

    expect(
      await packages.scormCommit(launch, {
        values: {
          'cmi.core.lesson_status': 'completed',
          'cmi.core.session_time': '00:05:00',
        },
        finish: true,
      }),
    ).toEqual({ ok: true, done: true });
    const attempt = await prisma.packageAttempt.findUniqueOrThrow({
      where: { id: launch.attempt_id },
    });
    expect(attempt).toMatchObject({
      completion_status: 'completed',
      total_time_s: 300,
    });
    expect(
      (attempt.cmi as Record<string, string>)['cmi.core.student_id'],
    ).toBeUndefined();
    expect((await progressOf(student, lesson.scorm))?.completed).toBe(true);

    // A second session resumes with the saved data.
    const again = await packages.resolveToken(
      tokenOf((await packages.launch(student, lesson.scorm)).url),
    );
    const resumed = await packages.scormStart(again);
    expect(resumed.values).toMatchObject({
      'cmi.core.entry': 'resume',
      'cmi.suspend_data': 'page=3',
      'cmi.core.total_time': '0000:05:00',
    });
  });

  it('runs a cmi5 AU: launched, fetch once, statement rules, moveOn and satisfied', async () => {
    const p = zip('c.zip', [
      { name: 'cmi5.xml', data: CMI5 },
      { name: 'au/index.html', data: '<p>AU</p>' },
    ]);
    await packages.importPackage(instructor, lesson.cmi5, p);
    const launched = await packages.launch(student, lesson.cmi5);
    const u = new URL(launched.url);
    expect(u.pathname).toMatch(/\/au\/index\.html$/);
    expect(u.searchParams.get('endpoint')).toBe(
      'https://content.example.test/content/lrs/',
    );
    expect(u.searchParams.get('activityId')).toBe('https://ex.org/au/1');
    const actor = JSON.parse(u.searchParams.get('actor')!);
    expect(actor).toEqual({
      objectType: 'Agent',
      account: { homePage: HOME, name: student },
    });
    const registration = u.searchParams.get('registration')!;

    const launch = await packages.resolveToken(tokenOf(launched.url));
    const launchedRows = await prisma.xapiStatement.findMany({
      where: {
        registration,
        verb_id: 'http://adlnet.gov/expapi/verbs/launched',
      },
    });
    expect(launchedRows).toHaveLength(1);

    const fetched = await packages.cmi5Fetch(launch);
    expect(fetched.status).toBe(200);
    expect((await packages.cmi5Fetch(launch)).status).toBe(400);
    const auth = `Basic ${fetched.body['auth-token']}`;
    const session = await lrs.authenticate(auth);
    await expect(lrs.authenticate('Basic bm9wZTpub3Bl')).rejects.toBeInstanceOf(
      LrsError,
    );

    const agentParam = JSON.stringify(actor);
    const q = {
      activityId: 'https://ex.org/au/1',
      agent: agentParam,
      registration,
      stateId: 'LMS.LaunchData',
    };
    const ld = await lrs.getState(session, q);
    expect(ld.kind).toBe('doc');
    expect(JSON.parse((ld as { body: string }).body)).toMatchObject({
      launchMode: 'Normal',
      moveOn: 'CompletedAndPassed',
      masteryScore: 0.8,
    });
    await expect(
      lrs.putState(session, q, Buffer.from('{}'), 'application/json', false),
    ).rejects.toMatchObject({ status: 403 });
    await lrs.putState(
      session,
      { ...q, stateId: 'bookmark' },
      Buffer.from('{"page":2}'),
      'application/json',
      false,
    );
    await lrs.putState(
      session,
      { ...q, stateId: 'bookmark' },
      Buffer.from('{"done":false}'),
      'application/json',
      true,
    );
    const bm = await lrs.getState(session, { ...q, stateId: 'bookmark' });
    expect(JSON.parse((bm as { body: string }).body)).toEqual({
      page: 2,
      done: false,
    });

    const stmt = (verb: string, extra: Record<string, unknown> = {}) => ({
      actor,
      verb: { id: `http://adlnet.gov/expapi/verbs/${verb}` },
      object: { id: 'https://ex.org/au/1' },
      context: { registration },
      ...extra,
    });
    await expect(
      lrs.postStatements(session, {
        ...stmt('initialized'),
        actor: { account: { homePage: HOME, name: outsider } },
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      lrs.postStatements(session, {
        ...stmt('initialized'),
        context: { registration: randomUUID() },
      }),
    ).rejects.toMatchObject({
      status: 403,
    });
    await lrs.postStatements(session, stmt('initialized'));
    await lrs.postStatements(session, stmt('completed'));
    await expect(
      lrs.postStatements(session, stmt('completed')),
    ).rejects.toMatchObject({ status: 403 });
    expect((await progressOf(student, lesson.cmi5))?.completed ?? false).toBe(
      false,
    );

    await expect(
      lrs.postStatements(
        session,
        stmt('passed', { result: { score: { scaled: 0.5 } } }),
      ),
    ).rejects.toMatchObject({
      status: 403,
    });
    await lrs.postStatements(
      session,
      stmt('passed', { result: { score: { scaled: 0.9 }, success: true } }),
    );
    await lrs.postStatements(
      session,
      stmt('terminated', { result: { duration: 'PT2M' } }),
    );

    const attempt = await prisma.packageAttempt.findUniqueOrThrow({
      where: { id: launch.attempt_id },
    });
    expect(attempt).toMatchObject({
      completion_status: 'completed',
      success_status: 'passed',
      total_time_s: 120,
    });
    expect(Number(attempt.score_scaled)).toBe(0.9);
    expect(attempt.satisfied_at).not.toBeNull();
    const satisfied = await prisma.xapiStatement.count({
      where: {
        registration,
        verb_id: 'https://w3id.org/xapi/adl/verbs/satisfied',
      },
    });
    expect(satisfied).toBe(1);
    expect((await progressOf(student, lesson.cmi5))?.completed).toBe(true);
    const cmi5Rows = await prisma.xapiStatement.count({
      where: { registration, source: 'cmi5' },
    });
    expect(cmi5Rows).toBe(4);
  });

  it('removes a package and its files from the lesson', async () => {
    const before = await prisma.courseLesson.findUniqueOrThrow({
      where: { id: lesson.scorm },
    });
    await expect(
      packages.removePackage(instructor, lesson.scorm),
    ).resolves.toEqual({ removed: true });
    const after = await prisma.courseLesson.findUniqueOrThrow({
      where: { id: lesson.scorm },
    });
    expect(after).toMatchObject({ content_type: 'text', package_id: null });
    expect(
      await prisma.contentPackage.count({ where: { id: before.package_id! } }),
    ).toBe(0);
    // Progress already earned stays.
    expect((await progressOf(student, lesson.scorm))?.completed).toBe(true);
  });
});
