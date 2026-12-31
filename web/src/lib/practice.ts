// Practice, review and placement (phase A, docs/MASTERY.md): API types and the offline queue.
//
// Answers are kept in this browser until the server has them, so a dropped connection never
// loses one. A session downloaded "for offline" also carries its answers and explanations, so
// feedback works without a connection; the server grades every answer again when it syncs.

import { authFetch } from '@/lib/auth';

export type PracticeKind = 'review' | 'adaptive' | 'placement';
export type SkillStatus = 'new' | 'learning' | 'mastered' | 'fading';

export interface PracticeItem {
  ref: string;
  skill_id: string;
  skill_name: string;
  skill_name_am: string | null;
  type: 'multiple_choice' | 'multiple_select' | 'true_false' | 'text';
  stem: string;
  options: string[];
  answered?: { answer: string; is_correct: boolean } | null;
  correct?: string;
  accepted_answers?: string[];
  explanation?: string | null;
}

export interface PracticeSession {
  id: string;
  kind: PracticeKind;
  status: 'open' | 'finished' | 'abandoned';
  course_id: string | null;
  skill_id: string | null;
  answered: number;
  correct: number;
  max_items: number;
  started_at: string;
  finished_at: string | null;
  result: Record<string, unknown> | null;
  items: PracticeItem[];
  next?: PracticeItem | null;
}

export interface AnswerResult {
  client_id: string;
  ref: string;
  is_correct: boolean;
  correct: string;
  accepted_answers: string[];
  explanation: string | null;
  duplicate: boolean;
}

export interface PracticeToday {
  due_skills: number;
  practised_skills: number;
  reviewed_today: boolean;
  open_session: { id: string; kind: PracticeKind; answered: number; max_items: number } | null;
  courses: { id: string; title: string; slug: string }[];
}

export interface MySkill {
  skill_id: string;
  name: string;
  name_am: string | null;
  subject: string | null;
  grade: number | null;
  framework: string;
  unit: { id: string; name: string; name_am: string | null } | null;
  p_known: number;
  attempts: number;
  correct: number;
  recall: number;
  status: SkillStatus;
  last_seen_at: string | null;
  next_review_at: string | null;
  mastered_at: string | null;
}

export interface SkillNode {
  id: string;
  slug: string;
  name: string;
  name_am: string | null;
  description: string | null;
  parent_id: string | null;
  framework: string;
  subject: string | null;
  grade: number | null;
  position: number;
}

/** The skill's name in the reader's language when there is one. */
export function skillName(
  s: { name?: string; name_am?: string | null; skill_name?: string; skill_name_am?: string | null },
  locale: string,
): string {
  const am = s.name_am ?? s.skill_name_am;
  return (locale === 'am' && am) || s.name || s.skill_name || '';
}

/** Error code from an API answer, when the server sent one. */
export async function errorCode(res: Response): Promise<string | null> {
  try {
    const body = await res.clone().json();
    return typeof body?.code === 'string' ? body.code : null;
  } catch {
    return null;
  }
}

// ── Local grading (offline sessions only) ────────────────────────────────────

function normalise(v: string): string {
  return v
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '');
}

/** The same rules as the server (backend/src/quiz/grading.ts), for instant offline feedback. */
export function gradeLocally(item: PracticeItem, answer: string): boolean | null {
  if (item.correct === undefined) return null;
  if (!answer.trim()) return false;
  if (item.type === 'text') {
    const given = normalise(answer);
    return [item.correct, ...(item.accepted_answers ?? [])].some((a) => normalise(a) === given);
  }
  if (item.type === 'multiple_select') {
    const sort = (s: string) =>
      [...new Set(s.split(',').map((x) => Number(x.trim())))].sort((a, b) => a - b).join(',');
    return sort(answer) === sort(item.correct);
  }
  return answer.trim() === item.correct.trim();
}

// ── The answer queue ─────────────────────────────────────────────────────────

const KEY = 'axumia.practice.v1';

interface QueuedAnswer {
  client_id: string;
  ref: string;
  answer: string;
  answered_at: string;
}

interface Stored {
  sessions: Record<string, { session: PracticeSession; queue: QueuedAnswer[]; savedAt: string }>;
}

function read(): Stored {
  if (typeof window === 'undefined') return { sessions: {} };
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Stored) : null;
    return parsed && parsed.sessions ? parsed : { sessions: {} };
  } catch {
    return { sessions: {} };
  }
}

function write(s: Stored) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage full or blocked: answers then go straight to the server only
  }
}

export function storedSession(id: string): PracticeSession | null {
  return read().sessions[id]?.session ?? null;
}

export function pendingCount(id?: string): number {
  const s = read();
  return Object.entries(s.sessions)
    .filter(([sid]) => !id || sid === id)
    .reduce((n, [, v]) => n + v.queue.length, 0);
}

export function keepSession(session: PracticeSession) {
  const s = read();
  const queue = s.sessions[session.id]?.queue ?? [];
  s.sessions[session.id] = { session, queue, savedAt: new Date().toISOString() };
  // Keep the five most recent sessions
  const ids = Object.entries(s.sessions)
    .sort((a, b) => b[1].savedAt.localeCompare(a[1].savedAt))
    .map(([id]) => id);
  for (const old of ids.slice(5)) {
    if (s.sessions[old].queue.length === 0) delete s.sessions[old];
  }
  write(s);
}

export function forgetSession(id: string) {
  const s = read();
  if (s.sessions[id]?.queue.length) return; // never drop answers the server doesn't have yet
  delete s.sessions[id];
  write(s);
}

function newClientId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return 'a' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function queueAnswer(sessionId: string, ref: string, answer: string): QueuedAnswer {
  const s = read();
  const entry = s.sessions[sessionId];
  const q: QueuedAnswer = {
    client_id: newClientId(),
    ref,
    answer,
    answered_at: new Date().toISOString(),
  };
  if (entry) {
    entry.queue.push(q);
    const item = entry.session.items.find((i) => i.ref === ref);
    if (item) {
      item.answered = { answer, is_correct: gradeLocally(item, answer) ?? false };
    }
    write(s);
  }
  return q;
}

/**
 * Sends a session's queued answers. Returns the server's results, or null when offline. Answers
 * stay queued until the server has saved them.
 */
export async function syncSession(
  sessionId: string,
): Promise<{ results: AnswerResult[]; answered: number; correct: number; finished: boolean } | null> {
  const s = read();
  const entry = s.sessions[sessionId];
  if (!entry || entry.queue.length === 0) return null;
  const batch = entry.queue.slice(0, 50);
  let res: Response;
  try {
    res = await authFetch(`/api/practice/sessions/${sessionId}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers: batch }),
    });
  } catch {
    return null; // no connection: try again later
  }
  if (res.status === 409 || res.status === 404 || res.status === 400) {
    // The session ended or is gone: these answers can't be saved any more
    const after = read();
    if (after.sessions[sessionId]) after.sessions[sessionId].queue = [];
    write(after);
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json();
  const after = read();
  const sent = new Set(batch.map((b) => b.client_id));
  if (after.sessions[sessionId]) {
    after.sessions[sessionId].queue = after.sessions[sessionId].queue.filter(
      (q) => !sent.has(q.client_id),
    );
  }
  write(after);
  return data;
}

/** Sends every session's queued answers (called when the connection comes back). */
export async function syncAll(): Promise<number> {
  const ids = Object.keys(read().sessions);
  let sent = 0;
  for (const id of ids) {
    const before = pendingCount(id);
    if (before === 0) continue;
    const r = await syncSession(id);
    if (r) sent += before - pendingCount(id);
  }
  return sent;
}
