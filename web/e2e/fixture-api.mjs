// A stand-in for the Axumia API so the accessibility checks run without a backend or database.
// Every public read returns an empty but well-formed answer; every session read says "signed out".
import http from 'node:http';

const port = Number(process.env.E2E_API_PORT || 4010);
const webOrigin = process.env.E2E_WEB_ORIGIN || 'http://localhost:3100';

const page = (data = []) => ({ data, total: data.length, page: 1, limit: 12, totalPages: 0, meta: { total: data.length, page: 1, limit: 12 } });

// One published course and one instructor, for the search-engine checks (e2e/seo.spec.ts)
const instructorUser = { id: 'u-1', first_name: 'Hanna', last_name: 'Tesfaye', image: null };
const course = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'amharic-for-beginners',
  title: 'Amharic for Beginners',
  description: '<p>Learn to read and write Fidel, greet people and hold a simple conversation.</p>',
  price: '450.00',
  currency: 'ETB',
  language: 'am',
  level: 'beginner',
  status: 'published',
  thumbnail: null,
  updated_at: '2026-12-01T00:00:00.000Z',
  avgRating: 4.6,
  _count: { reviews: 12, purchases: 40 },
  instructor: { id: 'p-1', user_id: 'u-1', headline: 'Amharic teacher', user: instructorUser },
  lessons: [],
  sections: [],
  courseReviews: [],
};
const instructor = {
  id: 'p-1',
  user_id: 'u-1',
  headline: 'Amharic teacher',
  bio: 'I have taught Amharic to adults for nine years.',
  is_active: true,
  skills: ['Amharic', 'Ge\'ez'],
  updated_at: '2026-12-01T00:00:00.000Z',
  user: instructorUser,
  courses: [],
  reviews: [],
};

const routes = [
  [/^\/api\/courses\/?$/, (url) => (url.searchParams.get('limit') === '100' ? page([course]) : page())],
  [/^\/api\/courses\/amharic-for-beginners$/, () => course],
  [/^\/api\/users\/instructors\/p-1\/public$/, () => instructor],
  [/^\/api\/courses\/categories/, () => []],
  [/^\/api\/instructors\/?$/, () => page()],
  [/^\/api\/users\/instructors\/?$/, (url) => (url.searchParams.get('limit') === '100' ? page([instructor]) : page())],
  [/^\/api\/categories/, () => []],
  [/^\/api\/(gamification\/)?leaderboard\/?$/, () => []],
  // Skills map (phase A): a subject, a grade and two units
  [/^\/api\/skills\/?$/, () => ({
    subjects: ['mathematics'],
    skills: [
      { id: 's-1', slug: 'et.mathematics', name: 'Mathematics', name_am: 'ሂሳብ', description: 'Ethiopian secondary curriculum.', parent_id: null, framework: 'curriculum', subject: 'mathematics', grade: null, position: 0, is_active: true },
      { id: 's-2', slug: 'et.mathematics.g9', name: 'Mathematics, Grade 9', name_am: null, description: null, parent_id: 's-1', framework: 'curriculum', subject: 'mathematics', grade: 9, position: 9, is_active: true },
      { id: 's-3', slug: 'et.mathematics.g9.u1', name: 'Unit 1: The number system', name_am: null, description: null, parent_id: 's-2', framework: 'curriculum', subject: 'mathematics', grade: 9, position: 1, is_active: true },
      { id: 's-4', slug: 'et.mathematics.g9.u2', name: 'Unit 2: Solving equations', name_am: null, description: null, parent_id: 's-2', framework: 'curriculum', subject: 'mathematics', grade: 9, position: 2, is_active: true },
      { id: 's-5', slug: 'job.digital', name: 'Digital literacy', name_am: null, description: null, parent_id: null, framework: 'job', subject: 'digital', grade: null, position: 0, is_active: true },
    ],
  })],
  // Leaderboards: a few rows so the tables are checked, not just the empty state
  [/^\/api\/leaderboards\/learners/, () => ({
    board: 'learners',
    period: 'week',
    starts_at: '2030-01-06T21:00:00.000Z',
    resets_at: '2030-01-13T21:00:00.000Z',
    course: null,
    daily_xp_cap: 500,
    total_ranked: 3,
    entries: [
      { rank: 1, name: 'Abebe K.', avatar: null, anonymous: false, xp: 480, level: 4, current_streak: 6, is_me: false },
      { rank: 2, name: null, avatar: null, anonymous: true, xp: 300, level: 3, current_streak: 0, is_me: false },
      { rank: 2, name: 'Sara T.', avatar: null, anonymous: false, xp: 300, level: 3, current_streak: 2, is_me: false },
    ],
  })],
  [/^\/api\/leaderboards\/instructors/, () => ({
    board: 'instructors',
    period: 'month',
    starts_at: '2029-12-31T21:00:00.000Z',
    resets_at: '2030-01-31T21:00:00.000Z',
    learner_cap: 100,
    total_ranked: 1,
    entries: [
      {
        rank: 1, instructor_id: '00000000-0000-4000-8000-000000000001', name: 'Hana Girma', avatar: null,
        headline: 'Mathematics teacher', score: 412, average_rating: 4.8, review_count: 37, learners: 21,
        course_completions: 6, sessions_delivered: 9, published_courses: 3, is_me: false,
      },
    ],
  })],
  [/^\/health/, () => ({ status: 'ok' })],
  // Phase 7: a parent's consent link that is still waiting for an answer
  [/^\/api\/privacy\/guardian\/[^/]+$/, () => ({
    learner_first_name: 'Abel',
    status: 'pending',
    expires_at: '2030-01-01T00:00:00.000Z',
    consent_age: 16,
    privacy_version: '2026-12-15',
  })],
];

// Signed-in pages (checklist part 31): a test sets the cookie e2e_user=student or
// e2e_user=instructor, and the session and the pages' reads below answer as that person.
const people = {
  student: { id: 's-1', email: 'abel@example.test', first_name: 'Abel', last_name: 'Girma', role: 'student', is_email_verified: true },
  instructor: { ...instructorUser, email: 'hanna@example.test', role: 'instructor', is_email_verified: true },
};
const conversation = {
  id: 'c-1',
  context_type: 'course',
  context_id: course.id,
  context_title: course.title,
  other: instructorUser,
  blocked: false,
  last_message: { body: 'Yes, chapter 3 is on the exam.', from_me: false, created_at: '2026-12-20T09:00:00.000Z' },
  last_message_at: '2026-12-20T09:00:00.000Z',
  unread: 1,
};
const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
const signedInRoutes = [
  [/^\/api\/messages\/unread-count$/, () => ({ unread: 1 })],
  [/^\/api\/messages\/conversations\/?$/, () => ({ data: [conversation], has_more: false })],
  [/^\/api\/messages\/conversations\/c-1$/, () => ({
    ...conversation,
    blocked_by_me: false,
    can_send: true,
    other_read_at: '2026-12-20T08:00:00.000Z',
    has_more: false,
    messages: [
      { id: 'm-1', from_me: true, body: 'Is chapter 3 on the exam?', removed: null, created_at: '2026-12-20T08:00:00.000Z' },
      { id: 'm-2', from_me: false, body: 'Yes, chapter 3 is on the exam.', removed: null, created_at: '2026-12-20T09:00:00.000Z' },
      { id: 'm-3', from_me: true, body: null, removed: 'sender', created_at: '2026-12-20T09:05:00.000Z' },
    ],
  })],
  [/^\/api\/certificates\/?$/, () => []],
  [/^\/api\/payments\/instructor\/earnings\/report$/, () => ({
    time_zone: 'Africa/Addis_Ababa',
    totals: { gross: 13500, refunded: 450, fees: 2025, net: 11025 },
    months: months.map((month, i) => ({ month, gross: i * 100, refunded: 0, fees: i * 15, net: i * 85 })),
    items: [{ key: `course:${course.id}`, kind: 'course', course_id: course.id, title: course.title, gross: 13500, refunded: 450, fees: 2025, net: 11025 }],
    upcoming_releases: [{ date: '2026-12-30', amount: 382.5 }],
  })],
  [/^\/api\/payments\/instructor\/earnings$/, () => ({
    grossEarned: 13500, refunded: 450, platformFees: 2025, netEarned: 11025, totalPaidOut: 5000,
    availableBalance: 5642.5, heldBalance: 382.5, inFlight: 0, payouts: [], earningsLedger: [],
  })],
  [/^\/api\/courses\/instructor\/analytics$/, () => ({
    summary: { totalCourses: 1, publishedCourses: 1, totalEnrollments: 40, enrolledThisMonth: 4, totalRevenue: 13500, revenueThisMonth: 1800, avgRating: 4.6 },
    courses: [{ id: course.id, title: course.title, status: 'published', totalEnrollments: 40, enrolledThisMonth: 4, completionRate: 35, avgRating: 4.6 }],
  })],
  [/^\/api\/instructor\/courses\/[^/]+\/analytics$/, () => ({
    course: { id: course.id, title: course.title },
    time_zone: 'Africa/Addis_Ababa',
    enrolled: 40,
    completed: 14,
    completion_pct: 35,
    active_last_30_days: 11,
    months: [{ month: '2026-11', enrolled: 12, completed: 5 }, { month: '2026-12', enrolled: 4, completed: 0 }],
    lessons: [
      { position: 1, lesson_id: 'l-1', title: 'Fidel: the first row', content_type: 'video', started: 38, completed: 36, completed_pct: 90 },
      { position: 2, lesson_id: 'l-2', title: 'Greetings', content_type: 'video', started: 30, completed: 20, completed_pct: 50 },
      { position: 3, lesson_id: 'l-3', title: 'Numbers', content_type: 'quiz', started: 18, completed: 15, completed_pct: 37.5 },
    ],
    biggest_drop: { lesson_id: 'l-2', lost: 16, share: 44.4 },
    quizzes: [{ quiz_id: 'q-1', lesson_id: 'l-3', lesson_title: 'Numbers', pass_score: 70, attempts: 25, learners: 18, average_score: 74.2, passed_pct: 83.3, first_try_pass_pct: 61.1 }],
    ratings: { average: 4.6, count: 12, by_stars: [{ stars: 5, count: 8 }, { stars: 4, count: 3 }, { stars: 3, count: 1 }, { stars: 2, count: 0 }, { stars: 1, count: 0 }] },
  })],
];

function signedInAs(req) {
  const cookie = req.headers.cookie ?? '';
  const match = /(?:^|;\s*)e2e_user=(student|instructor)/.exec(cookie);
  return match ? people[match[1]] : null;
}

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://localhost:${port}`);
    res.setHeader('Access-Control-Allow-Origin', webOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'content-type, x-csrf-token, accept-language, x-auth-delivery');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    const person = signedInAs(req);
    if (person) {
      if (url.pathname === '/auth/me' || url.pathname === '/auth/refresh') {
        res.writeHead(200).end(JSON.stringify({ user: person, session: { amr: ['pwd'], mfaEnabled: false, mfaVerified: false }, csrfToken: 'e2e-csrf' }));
        return;
      }
      if (req.method === 'GET') {
        for (const [pattern, body] of signedInRoutes) {
          if (pattern.test(url.pathname)) {
            res.writeHead(200).end(JSON.stringify(body(url)));
            return;
          }
        }
      }
    }
    if (req.method === 'GET') {
      for (const [pattern, body] of routes) {
        if (pattern.test(url.pathname)) {
          res.writeHead(200).end(JSON.stringify(body(url)));
          return;
        }
      }
    }
    // Signed in: any other read is empty; writes are accepted
    if (person) {
      res.writeHead(200).end(JSON.stringify(req.method === 'GET' ? { data: [], total: 0 } : { ok: true }));
      return;
    }
    // Session, profile and anything else: signed out
    res.writeHead(401).end(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }));
  })
  .listen(port, () => console.log(`fixture API on ${port}`));
