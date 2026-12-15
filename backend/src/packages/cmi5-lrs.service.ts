import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EnrollmentService } from '../courses/enrollment.service';
import { XapiService } from '../integrations/xapi.service';
import { VERB, XapiStatement } from '../integrations/xapi-statements';
import { moveOnSatisfied } from './runtime';
import { MoveOn } from './manifest';
import {
  CMI5_SESSION,
  LaunchRecord,
  PackagesService,
  sha256,
} from './packages.service';

const MAX_STATEMENT_BYTES = 64 * 1024;
const MAX_STATEMENTS = 50;
const MAX_STATE_BYTES = 64 * 1024;
const MAX_STATE_DOCS = 32;
const LAUNCH_DATA = 'LMS.LaunchData';
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** An xAPI error with its HTTP status. */
export class LrsError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null;

/**
 * The small Learning Record Store a cmi5 AU talks to during its session (cmi5 §9 and xAPI 2.0
 * statements and state resources). It accepts only the launched learner, registration and
 * activity, applies the cmi5 rules on completed, passed and failed, and completes the lesson
 * when the AU's moveOn is met.
 */
@Injectable()
export class Cmi5LrsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly packages: PackagesService,
    private readonly enrollment: EnrollmentService,
    private readonly xapi: XapiService,
  ) {}

  /** The launch for `Authorization: Basic <auth-token>` from the fetch URL. */
  async authenticate(header: string | undefined): Promise<LaunchRecord> {
    const m = /^Basic\s+([A-Za-z0-9+/=]{20,200})$/.exec(header?.trim() ?? '');
    if (!m) throw new LrsError(401, 'Missing or malformed credentials.');
    const launch = await this.prisma.packageLaunch.findUnique({
      where: { auth_token_hash: sha256(m[1]) },
      include: { package: true, attempt: true },
    });
    if (
      !launch ||
      launch.expires_at < new Date() ||
      launch.package.kind !== 'cmi5'
    ) {
      throw new LrsError(401, 'These credentials are not valid.');
    }
    return launch;
  }

  private checkActor(launch: LaunchRecord, actor: unknown) {
    const account = obj(obj(actor)?.account);
    if (
      account?.homePage !== this.packages.homePage() ||
      account?.name !== launch.user_id
    ) {
      throw new LrsError(403, 'The actor is not the launched learner.');
    }
  }

  private checkRegistration(launch: LaunchRecord, registration: unknown) {
    if (registration !== launch.attempt.registration) {
      throw new LrsError(403, 'The registration does not match this launch.');
    }
  }

  // ── Statements ──────────────────────────────────────────────────────────────

  async postStatements(
    launch: LaunchRecord,
    body: unknown,
    statementId?: string,
  ): Promise<string[]> {
    const list = Array.isArray(body) ? body : [body];
    if (list.length === 0 || list.length > MAX_STATEMENTS) {
      throw new LrsError(
        400,
        `Send between 1 and ${MAX_STATEMENTS} statements.`,
      );
    }
    if (
      statementId !== undefined &&
      (list.length !== 1 || !UUID.test(statementId))
    ) {
      throw new LrsError(
        400,
        'statementId must be a UUID and name one statement.',
      );
    }
    const fresh = await this.prisma.packageAttempt.findUniqueOrThrow({
      where: { id: launch.attempt_id },
    });
    const state = {
      completed: fresh.completion_status === 'completed',
      passed: fresh.success_status === 'passed',
      failed: fresh.success_status === 'failed',
      score: fresh.score_scaled === null ? null : Number(fresh.score_scaled),
      seconds: 0,
    };
    const mastery =
      launch.package.mastery_score === null
        ? null
        : Number(launch.package.mastery_score);
    const now = new Date().toISOString();
    const accepted: XapiStatement[] = [];

    for (const raw of list) {
      const s = obj(raw);
      if (!s) throw new LrsError(400, 'A statement must be an object.');
      if (Buffer.byteLength(JSON.stringify(s)) > MAX_STATEMENT_BYTES) {
        throw new LrsError(413, 'A statement is too large.');
      }
      const id =
        statementId ?? (typeof s.id === 'string' ? s.id : randomUUID());
      if (!UUID.test(id))
        throw new LrsError(400, 'The statement id must be a UUID.');
      if (statementId && typeof s.id === 'string' && s.id !== statementId) {
        throw new LrsError(400, 'The statement id does not match statementId.');
      }
      this.checkActor(launch, s.actor);
      const verbId = obj(s.verb)?.id;
      const objectId = obj(s.object)?.id;
      if (typeof verbId !== 'string' || typeof objectId !== 'string') {
        throw new LrsError(
          400,
          'A statement needs a verb id and an object id.',
        );
      }
      const context = obj(s.context) ?? {};
      this.checkRegistration(launch, context.registration);
      const result = obj(s.result) ?? {};
      const scaled =
        typeof obj(result.score)?.scaled === 'number'
          ? (obj(result.score)!.scaled as number)
          : null;

      const defined = [
        VERB.initialized,
        VERB.completed,
        VERB.passed,
        VERB.failed,
        VERB.terminated,
      ] as string[];
      if (defined.includes(verbId) && objectId !== launch.package.activity_id) {
        throw new LrsError(
          403,
          'cmi5 statements must be about the launched AU.',
        );
      }
      // cmi5 §9.3: completed, passed and failed each happen at most once per registration,
      // passed and failed must agree with the mastery score, and nothing follows a pass.
      if (verbId === VERB.completed) {
        if (state.completed)
          throw new LrsError(403, 'The AU was already completed.');
        state.completed = true;
      } else if (verbId === VERB.passed) {
        if (state.passed) throw new LrsError(403, 'The AU was already passed.');
        if (mastery !== null && (scaled === null || scaled < mastery)) {
          throw new LrsError(
            403,
            'A pass needs a score at or above the mastery score.',
          );
        }
        state.passed = true;
        state.score = scaled ?? state.score;
      } else if (verbId === VERB.failed) {
        if (state.passed) throw new LrsError(403, 'The AU was already passed.');
        if (mastery !== null && scaled !== null && scaled >= mastery) {
          throw new LrsError(
            403,
            'A fail needs a score below the mastery score.',
          );
        }
        state.failed = true;
        state.score = scaled ?? state.score;
      } else if (
        verbId === VERB.terminated &&
        typeof result.duration === 'string'
      ) {
        const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(
          result.duration,
        );
        if (m)
          state.seconds +=
            Number(m[1] ?? 0) * 3600 +
            Number(m[2] ?? 0) * 60 +
            Number(m[3] ?? 0);
      }
      accepted.push({
        ...(s as unknown as XapiStatement),
        id,
        timestamp: typeof s.timestamp === 'string' ? s.timestamp : now,
        version: '2.0.0',
        ...({
          stored: now,
          authority: {
            objectType: 'Agent',
            account: {
              homePage: this.packages.homePage(),
              name: 'axumia-learnings',
            },
          },
        } as object),
      });
    }

    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: launch.lesson_id },
      select: { course_id: true },
    });
    const ids = accepted.map((a) => a.id);
    const existing = await this.prisma.xapiStatement.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    if (existing.length)
      throw new LrsError(409, 'A statement with this id already exists.');
    await this.xapi.record(this.prisma, accepted, {
      userId: launch.user_id,
      courseId: lesson?.course_id ?? null,
      source: 'cmi5',
    });

    const moveOn = (launch.package.move_on ?? 'NotApplicable') as MoveOn;
    const satisfiedNow =
      !fresh.satisfied_at &&
      moveOnSatisfied(moveOn, state.completed, state.passed);
    await this.prisma.packageAttempt.update({
      where: { id: fresh.id },
      data: {
        completion_status: state.completed ? 'completed' : 'incomplete',
        success_status: state.passed
          ? 'passed'
          : state.failed
            ? 'failed'
            : 'unknown',
        score_scaled:
          state.score === null ? null : Math.min(Math.max(state.score, 0), 1),
        total_time_s: {
          increment: Math.min(Math.round(state.seconds), 24 * 3600),
        },
        ...(state.completed && !fresh.completed_at
          ? { completed_at: new Date() }
          : {}),
        ...(satisfiedNow ? { satisfied_at: new Date() } : {}),
      },
    });
    if (satisfiedNow) {
      const session = this.sessionId(fresh.state_documents) ?? randomUUID();
      await this.xapi.record(
        this.prisma,
        [
          this.packages.lmsStatement(
            launch.user_id,
            VERB.satisfied,
            'satisfied',
            this.packages.packageIri(launch.package_id),
            fresh.registration,
            session,
          ),
        ],
        {
          userId: launch.user_id,
          courseId: lesson?.course_id ?? null,
          source: 'axumia',
        },
      );
      await this.enrollment.completeFromContent(
        launch.user_id,
        launch.lesson_id,
      );
    }
    return ids;
  }

  private sessionId(docs: Prisma.JsonValue): string | null {
    const ld = obj(obj(docs)?.[LAUNCH_DATA]);
    try {
      const parsed = JSON.parse(
        typeof ld?.body === 'string' ? ld.body : '',
      ) as Json;
      const s = obj(obj(parsed.contextTemplate)?.extensions)?.[CMI5_SESSION];
      return typeof s === 'string' ? s : null;
    } catch {
      return null;
    }
  }

  /** Statements of this registration, for an AU that reads back its own results. */
  async getStatements(launch: LaunchRecord, statementId?: string) {
    if (statementId) {
      const row = await this.prisma.xapiStatement.findFirst({
        where: { id: statementId, registration: launch.attempt.registration },
      });
      if (!row) throw new LrsError(404, 'No such statement.');
      return row.statement;
    }
    const rows = await this.prisma.xapiStatement.findMany({
      where: {
        registration: launch.attempt.registration,
        user_id: launch.user_id,
      },
      orderBy: { stored_at: 'desc' },
      take: 100,
    });
    return { statements: rows.map((r) => r.statement), more: '' };
  }

  // ── State documents ─────────────────────────────────────────────────────────

  private checkStateParams(launch: LaunchRecord, q: Record<string, unknown>) {
    if (q.activityId !== launch.package.activity_id) {
      throw new LrsError(403, 'activityId does not match this launch.');
    }
    let agentValue: unknown;
    try {
      agentValue = JSON.parse(typeof q.agent === 'string' ? q.agent : '');
    } catch {
      throw new LrsError(400, 'agent must be JSON.');
    }
    this.checkActor(launch, agentValue);
    if (q.registration !== undefined)
      this.checkRegistration(launch, q.registration);
    const stateId = typeof q.stateId === 'string' ? q.stateId : undefined;
    if (
      stateId !== undefined &&
      (stateId.length === 0 || stateId.length > 200)
    ) {
      throw new LrsError(400, 'stateId is not valid.');
    }
    return stateId;
  }

  async getState(launch: LaunchRecord, q: Record<string, unknown>) {
    const stateId = this.checkStateParams(launch, q);
    const attempt = await this.prisma.packageAttempt.findUniqueOrThrow({
      where: { id: launch.attempt_id },
    });
    const docs = (obj(attempt.state_documents) ?? {}) as Record<
      string,
      { contentType: string; body: string }
    >;
    if (stateId === undefined)
      return { kind: 'ids' as const, ids: Object.keys(docs) };
    const doc = docs[stateId];
    if (!doc) throw new LrsError(404, 'No such state document.');
    return {
      kind: 'doc' as const,
      contentType: doc.contentType,
      body: doc.body,
    };
  }

  async putState(
    launch: LaunchRecord,
    q: Record<string, unknown>,
    body: Buffer,
    contentType: string,
    merge: boolean,
  ) {
    const stateId = this.checkStateParams(launch, q);
    if (!stateId) throw new LrsError(400, 'stateId is required.');
    if (stateId === LAUNCH_DATA)
      throw new LrsError(403, 'LMS.LaunchData is read-only for the AU.');
    if (body.length > MAX_STATE_BYTES)
      throw new LrsError(413, 'The state document is too large.');
    const attempt = await this.prisma.packageAttempt.findUniqueOrThrow({
      where: { id: launch.attempt_id },
    });
    const docs = {
      ...((obj(attempt.state_documents) ?? {}) as Record<
        string,
        { contentType: string; body: string }
      >),
    };
    if (!docs[stateId] && Object.keys(docs).length >= MAX_STATE_DOCS) {
      throw new LrsError(413, 'Too many state documents.');
    }
    let text = body.toString('utf8');
    const type =
      contentType.split(';')[0].trim().toLowerCase() ||
      'application/octet-stream';
    // POST merges JSON objects (xAPI 2.0 §5.4 document merging).
    if (merge && docs[stateId] && type === 'application/json') {
      try {
        const before = JSON.parse(docs[stateId].body) as unknown;
        const after = JSON.parse(text) as unknown;
        if (obj(before) && obj(after))
          text = JSON.stringify({ ...obj(before), ...obj(after) });
        else throw new Error('not objects');
      } catch {
        throw new LrsError(400, 'Only JSON objects can be merged.');
      }
    }
    docs[stateId] = { contentType: type, body: text };
    await this.prisma.packageAttempt.update({
      where: { id: attempt.id },
      data: { state_documents: docs as Prisma.InputJsonValue },
    });
  }

  async deleteState(launch: LaunchRecord, q: Record<string, unknown>) {
    const stateId = this.checkStateParams(launch, q);
    const attempt = await this.prisma.packageAttempt.findUniqueOrThrow({
      where: { id: launch.attempt_id },
    });
    const docs = {
      ...((obj(attempt.state_documents) ?? {}) as Record<string, unknown>),
    };
    if (stateId === undefined) {
      for (const k of Object.keys(docs)) if (k !== LAUNCH_DATA) delete docs[k];
    } else {
      if (stateId === LAUNCH_DATA)
        throw new LrsError(403, 'LMS.LaunchData is read-only for the AU.');
      delete docs[stateId];
    }
    await this.prisma.packageAttempt.update({
      where: { id: attempt.id },
      data: { state_documents: docs as Prisma.InputJsonValue },
    });
  }
}
