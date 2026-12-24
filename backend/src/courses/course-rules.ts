/**
 * Rules for building and publishing a course (docs/COURSE_FLOW.md). Pure functions, so the
 * publish route, the readiness checklist and the tests all use the same rules.
 */
import {
  accessibilityNeed,
  meetsMediaAlternative,
} from '../text-tracks/text-track';

export const COURSE_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export const COURSE_LANGUAGES = ['am', 'en', 'om', 'ti'] as const;

export const COURSE_LIMITS = {
  titleMax: 200,
  descriptionMax: 10_000,
  /** Below this the checklist suggests a longer description; it doesn't block publishing. */
  descriptionRecommended: 100,
  priceMax: 1_000_000,
  tagsMax: 10,
  tagMax: 30,
  listMax: 12,
  listItemMax: 200,
  sectionTitleMax: 200,
};

/**
 * The course's link. Latin letters and digits are kept; a title with none (an Amharic title,
 * for example) becomes `course`. A random suffix keeps links unique.
 */
export function courseSlug(title: string, suffix: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return `${base || 'course'}-${suffix}`;
}

/** Trimmed, lower-case, without duplicates or empty entries, at most `tagsMax`. */
export function normaliseTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().toLowerCase().replace(/\s+/g, ' ');
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out.slice(0, COURSE_LIMITS.tagsMax);
}

/** Trimmed lines without empty ones. */
export function normaliseList(items: readonly string[]): string[] {
  return items.map((s) => s.trim()).filter(Boolean);
}

export interface ReadinessLesson {
  id: string;
  title: string;
  section_id: string | null;
  content_type: string;
  is_published: boolean;
  video_key?: string | null;
  youtube_video_id?: string | null;
  external_url?: string | null;
  embed_code?: string | null;
  description?: string | null;
  package_id?: string | null;
  is_free_preview?: boolean;
  trackKinds: string[];
}

export interface ReadinessCourse {
  title: string | null;
  description: string | null;
  category_id: string | null;
  thumbnail: string | null;
  thumbnail_url?: string | null;
  price: number;
  learning_objectives: string[];
  sections: { id: string; title: string }[];
  lessons: ReadinessLesson[];
  instructorApproved: boolean;
}

export type ReadinessKey =
  | 'title'
  | 'description'
  | 'category'
  | 'lessons'
  | 'lessonContent'
  | 'mediaAlternatives'
  | 'instructorApproved'
  | 'thumbnail'
  | 'objectives'
  | 'descriptionLength'
  | 'freePreview'
  | 'emptySections';

export interface ReadinessItem {
  key: ReadinessKey;
  ok: boolean;
  /** A required item blocks publishing; the others are advice. */
  required: boolean;
  /** Where to fix it in the editor. */
  area: 'details' | 'curriculum' | 'pricing' | 'account';
  /** Lessons or sections that need attention. */
  lessons?: { lesson_id: string; title: string; needs?: string | null }[];
  sections?: { section_id: string; title: string }[];
}

/** Whether a lesson has the thing it is meant to show. */
export function lessonHasContent(l: ReadinessLesson): boolean {
  switch (l.content_type) {
    case 'youtube':
      return !!l.youtube_video_id;
    case 'video':
      return !!l.video_key;
    case 'pdf':
    case 'link':
    case 'audio':
      return !!l.external_url || !!l.video_key;
    case 'embedded':
      return !!l.embed_code;
    case 'text':
      return !!l.description?.trim();
    case 'package':
      return !!l.package_id;
    case 'quiz':
      return true;
    default:
      return !!(
        l.youtube_video_id ||
        l.video_key ||
        l.external_url ||
        l.embed_code
      );
  }
}

/** The publish checklist. Its required items are exactly what publishing enforces. */
export function courseReadiness(c: ReadinessCourse): ReadinessItem[] {
  const visible = c.lessons.filter((l) => l.is_published);
  const noContent = visible.filter((l) => !lessonHasContent(l));
  const noAlternative = visible.filter(
    (l) => !meetsMediaAlternative(l.content_type, l.trackKinds),
  );
  const emptySections = c.sections.filter(
    (s) => !visible.some((l) => l.section_id === s.id),
  );
  const description = c.description?.trim() ?? '';
  const asLessons = (ls: ReadinessLesson[], needs = false) =>
    ls.map((l) => ({
      lesson_id: l.id,
      title: l.title,
      ...(needs ? { needs: accessibilityNeed(l.content_type) } : {}),
    }));

  return [
    {
      key: 'title',
      ok: !!c.title?.trim(),
      required: true,
      area: 'details',
    },
    {
      key: 'description',
      ok: description.length > 0,
      required: true,
      area: 'details',
    },
    {
      key: 'category',
      ok: !!c.category_id,
      required: true,
      area: 'details',
    },
    {
      key: 'lessons',
      ok: visible.length > 0,
      required: true,
      area: 'curriculum',
    },
    {
      key: 'lessonContent',
      ok: noContent.length === 0,
      required: true,
      area: 'curriculum',
      lessons: asLessons(noContent),
    },
    {
      key: 'mediaAlternatives',
      ok: noAlternative.length === 0,
      required: true,
      area: 'curriculum',
      lessons: asLessons(noAlternative, true),
    },
    {
      key: 'instructorApproved',
      ok: c.instructorApproved,
      required: true,
      area: 'account',
    },
    {
      key: 'thumbnail',
      ok: !!(c.thumbnail || c.thumbnail_url),
      required: false,
      area: 'details',
    },
    {
      key: 'objectives',
      ok: c.learning_objectives.some((o) => o.trim()),
      required: false,
      area: 'details',
    },
    {
      key: 'descriptionLength',
      ok: description.length >= COURSE_LIMITS.descriptionRecommended,
      required: false,
      area: 'details',
    },
    {
      key: 'freePreview',
      ok: Number(c.price) === 0 || visible.some((l) => l.is_free_preview),
      required: false,
      area: 'curriculum',
    },
    {
      key: 'emptySections',
      ok: emptySections.length === 0,
      required: false,
      area: 'curriculum',
      sections: emptySections.map((s) => ({
        section_id: s.id,
        title: s.title,
      })),
    },
  ];
}

export function canPublish(items: ReadinessItem[]): boolean {
  return items.every((i) => !i.required || i.ok);
}

/**
 * Checks a requested curriculum order: every section and lesson of the course exactly once,
 * and every lesson in a section of this course (or none). Returns an error message or null.
 */
export function checkCurriculumOrder(
  existing: { sections: string[]; lessons: string[] },
  order: {
    sections: string[];
    lessons: { id: string; section_id: string | null }[];
  },
): string | null {
  const same = (a: string[], b: string[]) =>
    a.length === b.length &&
    new Set(a).size === a.length &&
    a.every((x) => b.includes(x));
  if (!same(order.sections, existing.sections)) {
    return 'List every section of the course once';
  }
  const lessonIds = order.lessons.map((l) => l.id);
  if (!same(lessonIds, existing.lessons)) {
    return 'List every lesson of the course once';
  }
  const sections = new Set(order.sections);
  if (
    order.lessons.some(
      (l) => l.section_id !== null && !sections.has(l.section_id),
    )
  ) {
    return 'A lesson is in a section that is not part of this course';
  }
  return null;
}

/**
 * Lesson positions from 1 across the whole course, in the order learners meet them: each
 * section's lessons in section order, then lessons outside any section. Within a group the
 * lessons keep the order they are given in. The player's "next lesson" follows this order.
 */
export function lessonPositions(
  sectionOrder: string[],
  lessons: { id: string; section_id: string | null }[],
): Map<string, { position: number; section_id: string | null }> {
  const rank = (s: string | null) => {
    const i = s === null ? -1 : sectionOrder.indexOf(s);
    return i < 0 ? sectionOrder.length : i;
  };
  const sorted = lessons
    .map((l, i) => ({ ...l, i }))
    .sort((a, b) => rank(a.section_id) - rank(b.section_id) || a.i - b.i);
  const out = new Map<
    string,
    { position: number; section_id: string | null }
  >();
  sorted.forEach((l, n) =>
    out.set(l.id, { position: n + 1, section_id: l.section_id }),
  );
  return out;
}
