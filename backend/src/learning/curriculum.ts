/**
 * Curriculum order and version snapshots (phase 4, L-06). Pure functions shared by the
 * version service, the learning gate and the tests.
 */
import { createHash } from 'crypto';

export interface SnapshotSection {
  id: string;
  title: string;
  position: number;
}

export interface SnapshotLesson {
  id: string;
  title: string;
  section_id: string | null;
  position: number;
  content_type: string;
  requires_progress: boolean;
  duration_s: number | null;
  quiz_id: string | null;
  is_gating: boolean;
}

export interface CurriculumSnapshot {
  sections: SnapshotSection[];
  lessons: SnapshotLesson[];
}

const byPosition = (
  a: { position: number; id: string },
  b: { position: number; id: string },
) => a.position - b.position || a.id.localeCompare(b.id);

/**
 * The order a learner meets lessons in: sections by position, lessons by position inside each
 * section, then lessons that have no section. This is how the course page lists them.
 */
export function curriculumOrder<
  L extends { id: string; position: number; section_id: string | null },
>(sections: readonly SnapshotSection[], lessons: readonly L[]): L[] {
  const sectionRank = new Map(
    [...sections].sort(byPosition).map((s, i) => [s.id, i]),
  );
  const rank = (l: L) =>
    l.section_id && sectionRank.has(l.section_id)
      ? sectionRank.get(l.section_id)!
      : Number.MAX_SAFE_INTEGER;
  return [...lessons].sort((a, b) => rank(a) - rank(b) || byPosition(a, b));
}

/** JSON with keys sorted at every level, so equal snapshots always hash the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(',')}}`;
}

export function snapshotHash(snapshot: CurriculumSnapshot): string {
  const normalised: CurriculumSnapshot = {
    sections: [...snapshot.sections].sort(byPosition),
    lessons: [...snapshot.lessons].sort(byPosition),
  };
  return createHash('sha256').update(canonicalJson(normalised)).digest('hex');
}

/** Reads a stored snapshot defensively; old or hand-edited rows may miss fields. */
export function parseSnapshot(raw: unknown): CurriculumSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<CurriculumSnapshot>;
  if (!Array.isArray(value.lessons)) return null;
  return {
    sections: Array.isArray(value.sections) ? value.sections : [],
    lessons: value.lessons,
  };
}

/**
 * Lessons a learner must finish: those in their pinned version that still exist and are
 * published. Without a pinned snapshot, every published lesson counts.
 */
export function requiredLessonIds(
  pinned: CurriculumSnapshot | null,
  publishedNow: readonly string[],
): string[] {
  if (!pinned) return [...publishedNow];
  const live = new Set(publishedNow);
  return pinned.lessons.map((l) => l.id).filter((id) => live.has(id));
}
