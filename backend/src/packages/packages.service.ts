import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EnrollmentService } from '../courses/enrollment.service';
import { LearningGateService } from '../learning/learning-gate.service';
import { XapiService } from '../integrations/xapi.service';
import {
  agent,
  VERB,
  XAPI_VERSION,
  XapiStatement,
} from '../integrations/xapi-statements';
import { PackageStoreService } from './package-store.service';
import { readManifest, MoveOn, PackageKind } from './manifest';
import { extractZip, listZip, PackageError } from './zip-reader';
import {
  contentTypeFor,
  moveOnSatisfied,
  sanitizeCmi,
  scormOutcome,
} from './runtime';

export const LAUNCH_TTL_MS = 8 * 60 * 60 * 1000;
/** Path segment reserved for Axumia's own run-time files inside a package's URL space. */
export const RESERVED = '__axumia';
export const CMI5_CATEGORY =
  'https://w3id.org/xapi/cmi5/context/categories/cmi5';
export const CMI5_SESSION =
  'https://w3id.org/xapi/cmi5/context/extensions/sessionid';
export const CMI5_MASTERY =
  'https://w3id.org/xapi/cmi5/context/extensions/masteryscore';

export const sha256 = (v: string) =>
  createHash('sha256').update(v).digest('hex');

export type LaunchRecord = Prisma.PackageLaunchGetPayload<{
  include: { package: true; attempt: true };
}>;

@Injectable()
export class PackagesService {
  private readonly logger = new Logger(PackagesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly store: PackageStoreService,
    private readonly enrollment: EnrollmentService,
    private readonly gate: LearningGateService,
    private readonly xapi: XapiService,
  ) {}

  // ── Origins ─────────────────────────────────────────────────────────────────

  /**
   * Where package files are served. Packages are someone else's HTML and JavaScript, so in
   * production they need their own host (CONTENT_ORIGIN); development falls back to the API.
   */
  contentOrigin(): string {
    const origin = this.config.get<string>('CONTENT_ORIGIN');
    if (origin) return origin.replace(/\/+$/, '');
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new ServiceUnavailableException({
        code: 'PACKAGES_NOT_CONFIGURED',
        message: 'Course packages are not set up on this server yet.',
      });
    }
    return (
      this.config.get<string>('API_PUBLIC_URL') || 'http://localhost:3000'
    ).replace(/\/+$/, '');
  }

  /** The host package requests must arrive on, or null when any host may serve them (development). */
  contentHost(): string | null {
    const origin = this.config.get<string>('CONTENT_ORIGIN');
    return origin ? new URL(origin).hostname : null;
  }

  /** Origins allowed to frame package pages: the web app. */
  frameAncestors(): string[] {
    return (this.config.get<string>('FRONTEND_URL') || 'http://localhost:3002')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean)
      .map((o) => {
        try {
          return new URL(o).origin;
        } catch {
          return null;
        }
      })
      .filter((o): o is string => !!o);
  }

  homePage(): string {
    return this.xapi.homePage();
  }

  // ── Instructor: import and remove ──────────────────────────────────────────

  private async lessonForEditor(userId: string, lessonId: string) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: {
        id: true,
        course_id: true,
        package_id: true,
        course: { select: { instructor: { select: { user_id: true } } } },
      },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (
      lesson.course.instructor?.user_id !== userId &&
      user?.role !== 'admin'
    ) {
      throw new ForbiddenException(
        'Only the course instructor can change this lesson',
      );
    }
    return lesson;
  }

  /** Imports a SCORM 1.2, SCORM 2004 or cmi5 zip into a lesson. The zip is checked fully first. */
  async importPackage(userId: string, lessonId: string, zipPath: string) {
    const lesson = await this.lessonForEditor(userId, lessonId);
    this.contentOrigin();

    let listing: Awaited<ReturnType<typeof listZip>>;
    let manifest: ReturnType<typeof readManifest>;
    try {
      listing = await listZip(zipPath, ['imsmanifest.xml', 'cmi5.xml']);
      const topLevel = new Map(
        [...listing.texts].filter(([p]) => !p.includes('/')),
      );
      manifest = readManifest(topLevel);
      if (listing.files.some((f) => f.path.split('/')[0] === RESERVED)) {
        throw new PackageError(
          'RESERVED_NAME',
          `A package cannot have a top-level ${RESERVED} folder.`,
        );
      }
      if (!listing.files.some((f) => f.path === manifest.launchPath)) {
        throw new PackageError(
          'LAUNCH_FILE_MISSING',
          `The manifest opens ${manifest.launchPath}, but the zip does not contain it.`,
        );
      }
    } catch (err) {
      if (err instanceof PackageError) {
        throw new BadRequestException({
          code: `PACKAGE_${err.code}`,
          message: err.message,
        });
      }
      throw err;
    }

    const packageId = randomUUID();
    const prefix = this.store.prefix(packageId);
    try {
      await extractZip(zipPath, (path, body, size) =>
        this.store.put(prefix + path, body, size, contentTypeFor(path)),
      );
    } catch (err) {
      await this.store.removePrefix(prefix);
      if (err instanceof PackageError) {
        throw new BadRequestException({
          code: `PACKAGE_${err.code}`,
          message: err.message,
        });
      }
      throw err;
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const pkg = await tx.contentPackage.create({
        data: {
          id: packageId,
          course_id: lesson.course_id,
          kind: manifest.kind,
          title: manifest.title,
          storage_prefix: prefix,
          launch_path: manifest.launchPath,
          activity_id: manifest.activityId,
          launch_parameters: manifest.launchParameters,
          move_on: manifest.moveOn,
          mastery_score: manifest.masteryScore,
          file_count: listing.files.length,
          total_bytes: BigInt(listing.totalBytes),
          manifest: {
            launchQuery: manifest.launchQuery,
            ownWindow: manifest.ownWindow,
            unitCount: manifest.unitCount,
          },
          created_by: userId,
        },
      });
      await tx.courseLesson.update({
        where: { id: lessonId },
        data: {
          content_type: 'package',
          package_id: pkg.id,
          // Completion comes from the package, never from the learner ticking it.
          requires_progress: true,
        },
      });
      return pkg;
    });
    if (lesson.package_id) await this.deletePackageIfUnused(lesson.package_id);
    return {
      id: created.id,
      kind: created.kind,
      title: created.title,
      launchPath: created.launch_path,
      fileCount: created.file_count,
      totalBytes: Number(created.total_bytes),
      unitCount: manifest.unitCount,
      moveOn: created.move_on,
    };
  }

  async removePackage(userId: string, lessonId: string) {
    const lesson = await this.lessonForEditor(userId, lessonId);
    if (!lesson.package_id) return { removed: false };
    await this.prisma.courseLesson.update({
      where: { id: lessonId },
      data: {
        content_type: 'text',
        package_id: null,
        requires_progress: false,
      },
    });
    await this.deletePackageIfUnused(lesson.package_id);
    return { removed: true };
  }

  private async deletePackageIfUnused(packageId: string) {
    const inUse = await this.prisma.courseLesson.count({
      where: { package_id: packageId },
    });
    if (inUse > 0) return;
    const pkg = await this.prisma.contentPackage.findUnique({
      where: { id: packageId },
    });
    if (!pkg) return;
    // Learner attempts go with the package (cascade); progress already earned stays.
    await this.prisma.contentPackage.delete({ where: { id: packageId } });
    await this.store.removePrefix(pkg.storage_prefix);
  }

  // ── Learner: launch ─────────────────────────────────────────────────────────

  async launch(userId: string, lessonId: string) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      include: { package: true },
    });
    if (!lesson?.package)
      throw new NotFoundException('This lesson has no package');
    const pkg = lesson.package;
    const purchase = await this.enrollment.checkOwnership(
      userId,
      lesson.course_id,
    );
    if (!purchase) throw new ForbiddenException('Not enrolled in course');
    const course = await this.prisma.course.findUnique({
      where: { id: lesson.course_id },
      select: { instructor: { select: { user_id: true } } },
    });
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    await this.gate.assertUnlocked(
      userId,
      lesson,
      course?.instructor?.user_id === userId || user?.role === 'admin',
    );
    const origin = this.contentOrigin();
    void this.purgeExpired();

    const attempt = await this.prisma.packageAttempt.upsert({
      where: { user_id_package_id: { user_id: userId, package_id: pkg.id } },
      create: {
        user_id: userId,
        lesson_id: lessonId,
        package_id: pkg.id,
        registration: randomUUID(),
      },
      update: {},
    });
    const token = randomBytes(32).toString('base64url');
    await this.prisma.packageLaunch.create({
      data: {
        token_hash: sha256(token),
        user_id: userId,
        lesson_id: lessonId,
        package_id: pkg.id,
        attempt_id: attempt.id,
        expires_at: new Date(Date.now() + LAUNCH_TTL_MS),
      },
    });
    const base = `${origin}/content/p/${token}/`;
    const meta = pkg.manifest as { launchQuery?: string; ownWindow?: boolean };
    const filePath = pkg.launch_path
      .split('/')
      .map(encodeURIComponent)
      .join('/');

    let url: string;
    if (pkg.kind === 'cmi5') {
      await this.startCmi5Session(userId, lesson.course_id, pkg, attempt);
      const actor = agent(this.homePage(), userId);
      const q = new URLSearchParams(meta.launchQuery ?? '');
      q.set('endpoint', `${origin}/content/lrs/`);
      q.set('fetch', `${base}${RESERVED}/fetch`);
      q.set('actor', JSON.stringify(actor));
      q.set('registration', attempt.registration);
      q.set('activityId', pkg.activity_id ?? '');
      url = `${base}${filePath}?${q.toString()}`;
    } else {
      url = `${base}${RESERVED}/scorm.html`;
    }
    return {
      url,
      kind: pkg.kind,
      title: pkg.title,
      ownWindow: !!meta.ownWindow,
      completion: attempt.completion_status,
      success: attempt.success_status,
      frameOrigin: origin,
    };
  }

  /** Writes `launched` and the LMS.LaunchData state document, as cmi5 §10 requires before launch. */
  private async startCmi5Session(
    userId: string,
    courseId: string,
    pkg: {
      id: string;
      activity_id: string | null;
      move_on: string | null;
      mastery_score: Prisma.Decimal | null;
      launch_parameters: string | null;
      manifest: Prisma.JsonValue;
    },
    attempt: {
      id: string;
      registration: string;
      state_documents: Prisma.JsonValue;
      satisfied_at: Date | null;
    },
  ) {
    const sessionId = randomUUID();
    const moveOn = (pkg.move_on ?? 'NotApplicable') as MoveOn;
    const mastery =
      pkg.mastery_score === null ? null : Number(pkg.mastery_score);
    const contextTemplate = {
      contextActivities: {
        grouping: [{ objectType: 'Activity', id: this.packageIri(pkg.id) }],
      },
      extensions: { [CMI5_SESSION]: sessionId },
    };
    const launchData = {
      contextTemplate,
      launchMode: 'Normal',
      launchMethod: (pkg.manifest as { ownWindow?: boolean })?.ownWindow
        ? 'OwnWindow'
        : 'AnyWindow',
      moveOn,
      ...(mastery !== null ? { masteryScore: mastery } : {}),
      ...(pkg.launch_parameters
        ? { launchParameters: pkg.launch_parameters }
        : {}),
    };
    const docs = {
      ...((attempt.state_documents as Record<string, unknown>) ?? {}),
    };
    docs['LMS.LaunchData'] = {
      contentType: 'application/json',
      body: JSON.stringify(launchData),
    };
    await this.prisma.packageAttempt.update({
      where: { id: attempt.id },
      data: { state_documents: docs as Prisma.InputJsonValue },
    });

    const statements: XapiStatement[] = [
      this.lmsStatement(
        userId,
        VERB.launched,
        'launched',
        pkg.activity_id ?? this.packageIri(pkg.id),
        attempt.registration,
        sessionId,
        {
          extensions: {
            'https://w3id.org/xapi/cmi5/context/extensions/launchmode':
              'Normal',
            'https://w3id.org/xapi/cmi5/context/extensions/moveon': moveOn,
            ...(pkg.launch_parameters
              ? {
                  'https://w3id.org/xapi/cmi5/context/extensions/launchparameters':
                    pkg.launch_parameters,
                }
              : {}),
          },
        },
      ),
    ];
    // An AU with nothing to achieve is satisfied the moment it is launched (cmi5 §9.6.2.2).
    if (moveOn === 'NotApplicable' && !attempt.satisfied_at) {
      statements.push(
        this.lmsStatement(
          userId,
          VERB.satisfied,
          'satisfied',
          this.packageIri(pkg.id),
          attempt.registration,
          sessionId,
        ),
      );
      await this.prisma.packageAttempt.update({
        where: { id: attempt.id },
        data: { satisfied_at: new Date() },
      });
    }
    await this.xapi.record(this.prisma, statements, {
      userId,
      courseId,
      source: 'axumia',
    });
    if (moveOn === 'NotApplicable') {
      const lessonId = await this.lessonOf(attempt.id);
      if (lessonId) await this.enrollment.completeFromContent(userId, lessonId);
    }
  }

  private async lessonOf(attemptId: string): Promise<string | null> {
    const a = await this.prisma.packageAttempt.findUnique({
      where: { id: attemptId },
      select: { lesson_id: true },
    });
    return a?.lesson_id ?? null;
  }

  packageIri(packageId: string): string {
    return `${this.homePage()}/xapi/activities/package/${packageId}`;
  }

  /** A statement the LMS itself makes about the learner (launched, satisfied). */
  lmsStatement(
    userId: string,
    verbId: string,
    verbName: string,
    objectId: string,
    registration: string,
    sessionId: string,
    context: { extensions?: Record<string, unknown> } = {},
  ): XapiStatement {
    return {
      id: randomUUID(),
      actor: agent(this.homePage(), userId),
      verb: { id: verbId, display: { 'en-US': verbName } },
      object: { objectType: 'Activity', id: objectId },
      context: {
        registration,
        contextActivities: {
          category: [{ objectType: 'Activity', id: CMI5_CATEGORY }],
        },
        extensions: { [CMI5_SESSION]: sessionId, ...context.extensions },
      },
      timestamp: new Date().toISOString(),
      version: XAPI_VERSION,
    };
  }

  // ── Content host: tokens and files ──────────────────────────────────────────

  async resolveToken(token: string): Promise<LaunchRecord> {
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) throw new NotFoundException();
    const launch = await this.prisma.packageLaunch.findUnique({
      where: { token_hash: sha256(token) },
      include: { package: true, attempt: true },
    });
    if (!launch || launch.expires_at < new Date())
      throw new NotFoundException();
    return launch;
  }

  file(launch: LaunchRecord, segments: string[], range?: string) {
    const path = segments.join('/');
    if (
      !path ||
      segments.some((s) => !s || s === '.' || s === '..' || s.includes('\\'))
    ) {
      throw new NotFoundException();
    }
    return this.store.get(launch.package.storage_prefix + path, range);
  }

  // ── SCORM ───────────────────────────────────────────────────────────────────

  /** The values a SCO starts with: saved ones plus read-only learner details. */
  async scormStart(launch: LaunchRecord) {
    const user = await this.prisma.user.findUnique({
      where: { id: launch.user_id },
      select: { first_name: true, last_name: true },
    });
    const kind = launch.package.kind as PackageKind;
    const saved = sanitizeCmi(kind, launch.attempt.cmi);
    const resumed =
      !!saved['cmi.suspend_data'] ||
      launch.attempt.completion_status !== 'not attempted';
    const name =
      `${user?.last_name ?? ''}, ${user?.first_name ?? ''}`.replace(
        /^, |, $/g,
        '',
      ) || 'Learner';
    const mastery =
      launch.package.mastery_score === null
        ? null
        : Number(launch.package.mastery_score);
    const meta = launch.package.manifest as { launchQuery?: string };
    if (kind === 'scorm12') {
      return {
        kind,
        launchQuery: meta.launchQuery ?? '',
        values: {
          ...saved,
          'cmi.core.student_id': launch.user_id,
          'cmi.core.student_name': name,
          'cmi.core.credit': 'credit',
          'cmi.core.entry': resumed ? 'resume' : 'ab-initio',
          'cmi.core.lesson_mode': 'normal',
          'cmi.core.total_time': formatTimespan(launch.attempt.total_time_s),
          'cmi.core.lesson_status':
            saved['cmi.core.lesson_status'] ?? 'not attempted',
          ...(mastery !== null
            ? {
                'cmi.student_data.mastery_score': String(
                  Math.round(mastery * 100),
                ),
              }
            : {}),
          'cmi.launch_data': '',
        },
      };
    }
    return {
      kind,
      launchQuery: meta.launchQuery ?? '',
      values: {
        ...saved,
        'cmi.learner_id': launch.user_id,
        'cmi.learner_name': name,
        'cmi.credit': 'credit',
        'cmi.entry': resumed ? 'resume' : 'ab-initio',
        'cmi.mode': 'normal',
        'cmi.total_time': `PT${launch.attempt.total_time_s}S`,
        'cmi.completion_status': saved['cmi.completion_status'] ?? 'unknown',
        'cmi.success_status': saved['cmi.success_status'] ?? 'unknown',
        ...(mastery !== null
          ? { 'cmi.scaled_passing_score': String(mastery) }
          : {}),
        'cmi.launch_data': '',
      },
    };
  }

  /** Saves what the SCO set. On finish, adds the session time and, when done, completes the lesson. */
  async scormCommit(launch: LaunchRecord, body: unknown) {
    const kind = launch.package.kind as PackageKind;
    if (kind === 'cmi5') throw new NotFoundException();
    const input = (body && typeof body === 'object' ? body : {}) as {
      values?: unknown;
      finish?: unknown;
    };
    const update = sanitizeCmi(kind, input.values);
    const finish = input.finish === true;
    const current = await this.prisma.packageAttempt.findUniqueOrThrow({
      where: { id: launch.attempt_id },
    });
    const cmi = { ...sanitizeCmi(kind, current.cmi), ...update };
    const mastery =
      launch.package.mastery_score === null
        ? null
        : Number(launch.package.mastery_score);
    const outcome = scormOutcome(kind, cmi, mastery);
    const sessionSeconds = finish
      ? Math.min(Math.max(Math.round(outcome.sessionSeconds), 0), 24 * 3600)
      : 0;
    // The session time belongs to one session; it must not be added again by the next commit.
    if (finish)
      delete cmi[
        kind === 'scorm12' ? 'cmi.core.session_time' : 'cmi.session_time'
      ];
    const becameDone = outcome.done && !current.completed_at;
    // A passed attempt stays passed: a later run of the SCO cannot take the result away.
    const keepPassed = current.success_status === 'passed';
    await this.prisma.packageAttempt.update({
      where: { id: current.id },
      data: {
        cmi: cmi as Prisma.InputJsonValue,
        completion_status:
          current.completion_status === 'completed'
            ? 'completed'
            : outcome.completion,
        success_status: keepPassed ? 'passed' : outcome.success,
        score_scaled: keepPassed ? current.score_scaled : outcome.scoreScaled,
        total_time_s: { increment: sessionSeconds },
        ...(becameDone
          ? { completed_at: new Date(), satisfied_at: new Date() }
          : {}),
      },
    });
    if (becameDone)
      await this.enrollment.completeFromContent(
        launch.user_id,
        launch.lesson_id,
      );
    return { ok: true, done: outcome.done || !!current.completed_at };
  }

  // ── cmi5 fetch URL ──────────────────────────────────────────────────────────

  /** cmi5 §8.2: the fetch URL hands out one auth token, once. */
  async cmi5Fetch(
    launch: LaunchRecord,
  ): Promise<{ status: number; body: Record<string, string> }> {
    if (launch.package.kind !== 'cmi5') throw new NotFoundException();
    const raw = randomBytes(32).toString('base64url');
    const authToken = Buffer.from(`cmi5:${raw}`).toString('base64');
    const claimed = await this.prisma.packageLaunch.updateMany({
      where: { token_hash: launch.token_hash, fetched_at: null },
      data: { fetched_at: new Date(), auth_token_hash: sha256(authToken) },
    });
    if (claimed.count !== 1) {
      return {
        status: 400,
        body: {
          'error-code': '1',
          'error-text':
            'The fetch URL was already used. Launch the activity again.',
        },
      };
    }
    return { status: 200, body: { 'auth-token': authToken } };
  }

  async purgeExpired(): Promise<void> {
    try {
      await this.prisma.packageLaunch.deleteMany({
        where: {
          expires_at: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
      });
    } catch (err) {
      this.logger.debug(
        `Could not purge package launches: ${(err as Error).message}`,
      );
    }
  }
}

/** Seconds as a SCORM 1.2 CMITimespan (HHHH:MM:SS). */
export function formatTimespan(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.min(Math.floor(s / 3600), 9999);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(4, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
