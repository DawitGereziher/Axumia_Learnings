/** Shared validation for the course's own fields (docs/COURSE_FLOW.md §4). */
import { Transform } from 'class-transformer';
import { COURSE_LIMITS } from '../course-rules';

/** Trims a string; leaves anything else for the validators to refuse. */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Trims each entry of a list of strings and drops empty ones. */
export const TrimList = () =>
  Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? value
          .map((v) => (typeof v === 'string' ? v.trim() : v))
          .filter((v) => v !== '')
      : value,
  );

export { COURSE_LIMITS };
