import type { MoveOn, PackageKind } from './manifest';

/** The CMI values Axumia keeps between sessions, with their size limits (SCORM 1.2 / 2004 RTE). */
const KEPT_12: Record<string, number> = {
  'cmi.core.lesson_status': 20,
  'cmi.core.lesson_location': 255,
  'cmi.core.score.raw': 20,
  'cmi.core.score.min': 20,
  'cmi.core.score.max': 20,
  'cmi.core.exit': 20,
  'cmi.core.session_time': 30,
  'cmi.suspend_data': 4096,
  'cmi.comments': 4096,
};
const KEPT_2004: Record<string, number> = {
  'cmi.completion_status': 20,
  'cmi.success_status': 20,
  'cmi.location': 1000,
  'cmi.score.scaled': 20,
  'cmi.score.raw': 20,
  'cmi.score.min': 20,
  'cmi.score.max': 20,
  'cmi.progress_measure': 20,
  'cmi.exit': 20,
  'cmi.session_time': 30,
  'cmi.suspend_data': 64000,
};

export function keptKeys(kind: PackageKind): Record<string, number> {
  return kind === 'scorm12' ? KEPT_12 : KEPT_2004;
}

/** Only the known keys, as strings within their limits. Anything else is dropped. */
export function sanitizeCmi(
  kind: PackageKind,
  input: unknown,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input || typeof input !== 'object') return out;
  const kept = keptKeys(kind);
  for (const [key, limit] of Object.entries(kept)) {
    const v = (input as Record<string, unknown>)[key];
    if (typeof v === 'string' || typeof v === 'number')
      out[key] = String(v).slice(0, limit);
  }
  return out;
}

/** SCORM 1.2 CMITimespan, HHHH:MM:SS(.SS), in seconds (null when malformed). */
export function parseTimespan(v: string | undefined): number | null {
  const m = /^(\d{2,4}):([0-5]\d):([0-5]\d)(\.\d{1,2})?$/.exec(v ?? '');
  if (!m) return null;
  return (
    Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4] ?? 0)
  );
}

/** ISO 8601 duration as used by SCORM 2004 and xAPI (PnYnMnDTnHnMnS), in seconds. */
export function parseIsoDuration(v: string | undefined): number | null {
  const m =
    /^P(?:(\d+(?:\.\d+)?)Y)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(
      v ?? '',
    );
  if (!m || v === 'P' || v?.endsWith('T')) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
  return y * 31_536_000 + mo * 2_592_000 + d * 86_400 + h * 3600 + mi * 60 + s;
}

const num = (v: string | undefined): number | null => {
  if (v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export interface ScormOutcome {
  completion: 'completed' | 'incomplete' | 'not attempted' | 'unknown';
  success: 'passed' | 'failed' | 'unknown';
  /** -1..1, clamped to 0..1 for storage */
  scoreScaled: number | null;
  sessionSeconds: number;
  /** True when the package counts as done for progress and certificates. */
  done: boolean;
}

/**
 * Reads the outcome of a SCORM session. In 1.2 lesson_status carries both completion and
 * success; with a mastery score the LMS decides passed or failed from the raw score
 * (SCORM 1.2 RTE 3.4.4). In 2004 the two are separate; with a mastery score the success comes
 * from score.scaled, and a progress measure of 1 means completed.
 */
export function scormOutcome(
  kind: PackageKind,
  cmi: Record<string, string>,
  masteryScore: number | null,
): ScormOutcome {
  if (kind === 'scorm12') {
    let status = cmi['cmi.core.lesson_status'] ?? 'not attempted';
    const raw = num(cmi['cmi.core.score.raw']);
    const min = num(cmi['cmi.core.score.min']) ?? 0;
    const max = num(cmi['cmi.core.score.max']) ?? 100;
    const scaled = raw !== null && max > min ? (raw - min) / (max - min) : null;
    if (
      masteryScore !== null &&
      raw !== null &&
      ['completed', 'incomplete', 'browsed'].includes(status)
    ) {
      status = raw / 100 >= masteryScore ? 'passed' : 'failed';
    }
    const success =
      status === 'passed'
        ? 'passed'
        : status === 'failed'
          ? 'failed'
          : 'unknown';
    const completion =
      status === 'completed' || status === 'passed' || status === 'failed'
        ? 'completed'
        : status === 'incomplete' || status === 'browsed'
          ? 'incomplete'
          : 'not attempted';
    return {
      completion,
      success,
      scoreScaled: scaled === null ? null : Math.min(Math.max(scaled, 0), 1),
      sessionSeconds: parseTimespan(cmi['cmi.core.session_time']) ?? 0,
      done: status === 'completed' || status === 'passed',
    };
  }
  let completion = (cmi['cmi.completion_status'] ??
    'unknown') as ScormOutcome['completion'];
  if (
    !['completed', 'incomplete', 'not attempted', 'unknown'].includes(
      completion,
    )
  )
    completion = 'unknown';
  const progress = num(cmi['cmi.progress_measure']);
  if (completion === 'unknown' && progress !== null && progress >= 1)
    completion = 'completed';
  let success = (cmi['cmi.success_status'] ??
    'unknown') as ScormOutcome['success'];
  if (!['passed', 'failed', 'unknown'].includes(success)) success = 'unknown';
  const scaled = num(cmi['cmi.score.scaled']);
  if (masteryScore !== null && scaled !== null)
    success = scaled >= masteryScore ? 'passed' : 'failed';
  return {
    completion,
    success,
    scoreScaled: scaled === null ? null : Math.min(Math.max(scaled, 0), 1),
    sessionSeconds: parseIsoDuration(cmi['cmi.session_time']) ?? 0,
    done: completion === 'completed' || success === 'passed',
  };
}

/** cmi5 moveOn (cmi5 spec §9.6.2.2): whether the AU is satisfied. */
export function moveOnSatisfied(
  moveOn: MoveOn,
  completed: boolean,
  passed: boolean,
): boolean {
  switch (moveOn) {
    case 'Completed':
      return completed;
    case 'Passed':
      return passed;
    case 'CompletedAndPassed':
      return completed && passed;
    case 'CompletedOrPassed':
      return completed || passed;
    case 'NotApplicable':
      return true;
  }
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  xml: 'application/xml',
  xsd: 'application/xml',
  txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  vtt: 'text/vtt',
  pdf: 'application/pdf',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  wasm: 'application/wasm',
};

export function contentTypeFor(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return TYPES[ext] ?? 'application/octet-stream';
}
