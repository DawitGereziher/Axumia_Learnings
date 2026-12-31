// Shapes of the /api/leaderboards answers (docs/LEADERBOARD.md, section 3.4).

export type Period = 'week' | 'month' | 'quarter' | 'all';
export type Board = 'learners' | 'instructors';

export const LEARNER_PERIODS: Period[] = ['week', 'month', 'all'];
export const INSTRUCTOR_PERIODS: Period[] = ['month', 'quarter', 'all'];

/** Message keys for each period, in the pages.leaderboard namespace. */
export const PERIOD_KEYS: Record<Period, 'periodWeek' | 'periodMonth' | 'periodQuarter' | 'periodAll'> = {
  week: 'periodWeek',
  month: 'periodMonth',
  quarter: 'periodQuarter',
  all: 'periodAll',
};

export interface LearnerEntry {
  rank: number;
  name: string | null;
  avatar: string | null;
  anonymous: boolean;
  xp: number;
  level: number;
  current_streak: number;
  is_me: boolean;
}

export interface InstructorEntry {
  rank: number;
  instructor_id: string;
  name: string;
  avatar: string | null;
  headline: string | null;
  score: number;
  average_rating: number | null;
  review_count: number;
  learners: number;
  course_completions: number;
  sessions_delivered: number;
  published_courses: number;
  is_me: boolean;
}

interface BoardBase {
  period: Period;
  starts_at: string | null;
  resets_at: string | null;
  total_ranked: number;
}

export interface LearnerBoardResponse extends BoardBase {
  board: 'learners';
  course: { id: string; title: string } | null;
  /** Most leaderboard XP one learner can earn in a day */
  daily_xp_cap: number;
  entries: LearnerEntry[];
}

export interface InstructorBoardResponse extends BoardBase {
  board: 'instructors';
  /** Most points one learner can add to an instructor in a period */
  learner_cap: number;
  entries: InstructorEntry[];
}

export type LearnerStatus = 'ranked' | 'no_xp' | 'verify_email' | 'hidden' | 'excluded' | 'staff';
export type InstructorStatus = 'ranked' | 'no_points' | 'not_approved' | 'hidden' | 'excluded';

export interface LearnerStanding {
  period: Period;
  status: LearnerStatus;
  xp: number;
  rank: number | null;
  total_ranked: number;
  xp_to_next_rank: number | null;
  percentile: number | null;
}

export interface InstructorStanding {
  period: Period;
  status: InstructorStatus;
  score: number;
  rank: number | null;
  total_ranked: number;
  points_to_next_rank: number | null;
  breakdown: {
    lessons_completed: number;
    quiz_first_passes: number;
    course_completions: number;
    sessions_delivered: number;
    questions_answered: number;
    flagged_sessions: number;
    learners: number;
    learners_at_cap: number;
    learner_points: number;
    learner_points_before_cap: number;
    answer_points: number;
    penalty_points: number;
    rating: number;
    average_rating: number | null;
    review_count: number;
    quality_factor: number;
  };
}

export interface MyStanding {
  course_id: string | null;
  learner: LearnerStanding[];
  instructor: InstructorStanding[] | null;
  courses: { id: string; title: string; role: 'learner' | 'instructor' }[];
  daily_xp_cap: number;
  learner_cap: number;
}

export type Visibility = 'public' | 'anonymous' | 'hidden';

export interface Preferences {
  learner_visibility: Visibility;
  effective_learner_visibility: Visibility;
  minor_limited: boolean;
  instructor_visible: boolean;
  is_instructor: boolean;
  excluded: boolean;
  excluded_reason: string | null;
}
