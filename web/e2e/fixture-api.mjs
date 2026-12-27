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
  [/^\/api\/leaderboard/, () => []],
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
          res.writeHead(200).end(JSON.stringify(body(url)));
          return;
        }
      }
    }
    // Session, profile and anything else: signed out
    res.writeHead(401).end(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }));
  })
  .listen(port, () => console.log(`fixture API on ${port}`));
