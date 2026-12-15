import { randomUUID } from 'crypto';

/**
 * xAPI 2.0 statements (IEEE 9274.1.1-2023) for Axumia learning events. Pure builders: no I/O.
 * Verbs and activity types come from the ADL vocabulary, so any LRS and reporting tool reads them.
 */

export const XAPI_VERSION = '2.0.0';

export const VERB = {
  launched: 'http://adlnet.gov/expapi/verbs/launched',
  initialized: 'http://adlnet.gov/expapi/verbs/initialized',
  completed: 'http://adlnet.gov/expapi/verbs/completed',
  attempted: 'http://adlnet.gov/expapi/verbs/attempted',
  passed: 'http://adlnet.gov/expapi/verbs/passed',
  failed: 'http://adlnet.gov/expapi/verbs/failed',
  progressed: 'http://adlnet.gov/expapi/verbs/progressed',
  terminated: 'http://adlnet.gov/expapi/verbs/terminated',
  satisfied: 'https://w3id.org/xapi/adl/verbs/satisfied',
  earned: 'http://id.tincanapi.com/verb/earned',
} as const;

export const ACTIVITY = {
  course: 'http://adlnet.gov/expapi/activities/course',
  lesson: 'http://adlnet.gov/expapi/activities/lesson',
  assessment: 'http://adlnet.gov/expapi/activities/assessment',
  badge: 'http://id.tincanapi.com/activitytype/badge',
} as const;

export interface XapiAgent {
  objectType: 'Agent';
  account: { homePage: string; name: string };
}

export interface XapiActivity {
  objectType: 'Activity';
  id: string;
  definition?: { type?: string; name?: Record<string, string> };
}

export interface XapiStatement {
  id: string;
  actor: XapiAgent;
  verb: { id: string; display: Record<string, string> };
  object: XapiActivity;
  result?: {
    score?: { scaled?: number; raw?: number; min?: number; max?: number };
    success?: boolean;
    completion?: boolean;
    duration?: string;
    extensions?: Record<string, unknown>;
  };
  context?: {
    registration?: string;
    platform?: string;
    contextActivities?: {
      parent?: XapiActivity[];
      grouping?: XapiActivity[];
      category?: XapiActivity[];
    };
    extensions?: Record<string, unknown>;
  };
  timestamp: string;
  version: string;
}

export interface XapiContextInput {
  /** Site address; activity IRIs and actor accounts hang off it. */
  homePage: string;
  userId: string;
  registration?: string | null;
  at?: Date;
}

const name = (title: string | null | undefined) =>
  title ? { 'en-US': title.slice(0, 500) } : undefined;

export function agent(homePage: string, userId: string): XapiAgent {
  return { objectType: 'Agent', account: { homePage, name: userId } };
}

export function activity(
  homePage: string,
  kind: 'course' | 'lesson' | 'assessment' | 'badge',
  id: string,
  title?: string | null,
): XapiActivity {
  const segment =
    kind === 'assessment' ? 'quiz' : kind === 'badge' ? 'certificate' : kind;
  return {
    objectType: 'Activity',
    id: `${homePage.replace(/\/+$/, '')}/xapi/activities/${segment}/${encodeURIComponent(id)}`,
    definition: {
      type: ACTIVITY[kind],
      ...(name(title) ? { name: name(title) } : {}),
    },
  };
}

/** ISO 8601 duration for a number of seconds (xAPI result.duration). */
export function isoDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds * 100) / 100);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = Math.round((s - h * 3600 - m * 60) * 100) / 100;
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${rest || (!h && !m) ? `${rest}S` : ''}`;
}

function statement(
  ctx: XapiContextInput,
  verb: keyof typeof VERB,
  object: XapiActivity,
  extra: Pick<XapiStatement, 'result'> & {
    parent?: XapiActivity[];
    grouping?: XapiActivity[];
  } = {},
): XapiStatement {
  const s: XapiStatement = {
    id: randomUUID(),
    actor: agent(ctx.homePage, ctx.userId),
    verb: { id: VERB[verb], display: { 'en-US': verb } },
    object,
    timestamp: (ctx.at ?? new Date()).toISOString(),
    version: XAPI_VERSION,
    context: {
      platform: 'Axumia Learnings',
      ...(ctx.registration ? { registration: ctx.registration } : {}),
      ...(extra.parent || extra.grouping
        ? {
            contextActivities: {
              ...(extra.parent ? { parent: extra.parent } : {}),
              ...(extra.grouping ? { grouping: extra.grouping } : {}),
            },
          }
        : {}),
    },
  };
  if (extra.result) s.result = extra.result;
  return s;
}

export interface CourseRef {
  id: string;
  title: string | null;
}
export interface LessonRef extends CourseRef {
  courseId: string;
}

export function lessonCompleted(
  ctx: XapiContextInput,
  course: CourseRef,
  lesson: CourseRef,
): XapiStatement {
  const c = activity(ctx.homePage, 'course', course.id, course.title);
  return statement(
    ctx,
    'completed',
    activity(ctx.homePage, 'lesson', lesson.id, lesson.title),
    {
      result: { completion: true },
      parent: [c],
      grouping: [c],
    },
  );
}

export function courseProgressed(
  ctx: XapiContextInput,
  course: CourseRef,
  percent: number,
): XapiStatement {
  return statement(
    ctx,
    'progressed',
    activity(ctx.homePage, 'course', course.id, course.title),
    {
      result: {
        extensions: {
          'https://w3id.org/xapi/cmi5/result/extensions/progress':
            Math.round(percent),
        },
      },
    },
  );
}

export function courseCompleted(
  ctx: XapiContextInput,
  course: CourseRef,
): XapiStatement {
  return statement(
    ctx,
    'completed',
    activity(ctx.homePage, 'course', course.id, course.title),
    {
      result: { completion: true },
    },
  );
}

/** `attempted` plus `passed` or `failed`, as ADL's assessment profile does. */
export function quizResult(
  ctx: XapiContextInput,
  course: CourseRef,
  lesson: CourseRef,
  quiz: CourseRef,
  outcome: { scorePercent: number; passed: boolean; durationS: number },
): XapiStatement[] {
  const object = activity(ctx.homePage, 'assessment', quiz.id, quiz.title);
  const parent = [activity(ctx.homePage, 'lesson', lesson.id, lesson.title)];
  const grouping = [activity(ctx.homePage, 'course', course.id, course.title)];
  const result = {
    score: {
      scaled: Math.round(outcome.scorePercent * 100) / 10000,
      raw: outcome.scorePercent,
      min: 0,
      max: 100,
    },
    success: outcome.passed,
    completion: true,
    duration: isoDuration(outcome.durationS),
  };
  return [
    statement(ctx, 'attempted', object, { parent, grouping }),
    statement(ctx, outcome.passed ? 'passed' : 'failed', object, {
      result,
      parent,
      grouping,
    }),
  ];
}

export function certificateEarned(
  ctx: XapiContextInput,
  course: CourseRef,
  certificateNumber: string,
): XapiStatement {
  return statement(
    ctx,
    'earned',
    activity(
      ctx.homePage,
      'badge',
      certificateNumber,
      course.title ? `Certificate: ${course.title}` : null,
    ),
    { grouping: [activity(ctx.homePage, 'course', course.id, course.title)] },
  );
}
