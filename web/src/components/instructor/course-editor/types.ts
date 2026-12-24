/** Shapes the course editor reads from GET /api/courses/:id and /readiness (docs/COURSE_FLOW.md). */

export type CourseStatus = 'draft' | 'published' | 'archived';
export type EditorTab = 'details' | 'curriculum' | 'pricing' | 'publish' | 'reviews';

export interface EditorMaterial {
  id: string;
  title?: string | null;
  file_name?: string | null;
  file_size?: number | null;
  material_type?: string | null;
}

export interface EditorLesson {
  id: string;
  title: string;
  description?: string | null;
  content_type?: string | null;
  external_url?: string | null;
  video_key?: string | null;
  embed_code?: string | null;
  is_free_preview?: boolean;
  is_published?: boolean;
  duration_s?: number | null;
  section_id?: string | null;
  position?: number;
  materials?: EditorMaterial[];
  quiz?: { title?: string; pass_score?: number; _count?: { questions?: number } } | null;
}

export interface EditorSection {
  id: string;
  title: string;
  description?: string | null;
  position?: number;
}

export interface EditorCourse {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  price: string | number;
  status: CourseStatus;
  level?: string | null;
  language?: string | null;
  category_id?: string | null;
  tags?: string[];
  thumbnail?: string | null;
  thumbnail_url?: string | null;
  estimated_hours?: number | null;
  learning_objectives?: string[];
  prerequisites?: string[];
  sections?: EditorSection[];
  lessons?: EditorLesson[];
  _count?: { purchases?: number };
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
  required: boolean;
  area: 'details' | 'curriculum' | 'pricing' | 'account';
  lessons?: { lesson_id: string; title: string; needs?: string | null }[];
  sections?: { section_id: string; title: string }[];
}

export interface Readiness {
  status: CourseStatus;
  canPublish: boolean;
  items: ReadinessItem[];
}

/** The curriculum as learners meet it: each section's lessons in order, then the rest. */
export interface CurriculumGroup {
  section: EditorSection | null;
  lessons: EditorLesson[];
}

export function groupCurriculum(course: Pick<EditorCourse, 'sections' | 'lessons'>): CurriculumGroup[] {
  const sections = [...(course.sections ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const lessons = [...(course.lessons ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const known = new Set(sections.map((s) => s.id));
  const groups: CurriculumGroup[] = sections.map((s) => ({
    section: s,
    lessons: lessons.filter((l) => l.section_id === s.id),
  }));
  const rest = lessons.filter((l) => !l.section_id || !known.has(l.section_id));
  if (rest.length > 0) groups.push({ section: null, lessons: rest });
  return groups;
}

/** The body of PUT /api/courses/:id/curriculum/order for a list of groups. */
export function orderBody(groups: CurriculumGroup[]) {
  return {
    sections: groups.filter((g) => g.section).map((g) => g.section!.id),
    lessons: groups.flatMap((g) => g.lessons.map((l) => ({ id: l.id, section_id: g.section?.id ?? null }))),
  };
}

/** Moves item `i` of a list by `delta` places; returns a new list. */
export function move<T>(list: T[], i: number, delta: number): T[] {
  const j = i + delta;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export const COURSE_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export const COURSE_LANGUAGES = ['am', 'en', 'om', 'ti'] as const;

/** Lines of a textarea, trimmed, without empty ones. */
export const lines = (text: string) => text.split('\n').map((s) => s.trim()).filter(Boolean);
/** Comma-separated tags, trimmed, lower case, without duplicates. */
export const tagList = (text: string) =>
  [...new Set(text.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))].slice(0, 10);
