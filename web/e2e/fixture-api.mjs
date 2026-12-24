// A stand-in for the Axumia API so the accessibility checks run without a backend or database.
// Every public read returns an empty but well-formed answer; every session read says "signed out".
import http from 'node:http';

const port = Number(process.env.E2E_API_PORT || 4010);
const webOrigin = process.env.E2E_WEB_ORIGIN || 'http://localhost:3100';

const page = (data = []) => ({ data, total: data.length, page: 1, limit: 12, totalPages: 0, meta: { total: data.length, page: 1, limit: 12 } });

const routes = [
  [/^\/api\/courses\/?$/, () => page()],
  [/^\/api\/courses\/categories/, () => []],
  [/^\/api\/instructors\/?$/, () => page()],
  [/^\/api\/users\/instructors\/?$/, () => page()],
  [/^\/api\/categories/, () => []],
  [/^\/api\/(gamification\/)?leaderboard\/?$/, () => []],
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

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://localhost:${port}`);
    res.setHeader('Access-Control-Allow-Origin', webOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'content-type, x-csrf-token, accept-language');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    if (req.method === 'GET') {
      for (const [pattern, body] of routes) {
        if (pattern.test(url.pathname)) {
          res.writeHead(200).end(JSON.stringify(body()));
          return;
        }
      }
    }
    // Session, profile and anything else: signed out
    res.writeHead(401).end(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }));
  })
  .listen(port, () => console.log(`fixture API on ${port}`));
