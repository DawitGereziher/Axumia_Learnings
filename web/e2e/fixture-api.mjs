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
          res.writeHead(200).end(JSON.stringify(body()));
          return;
        }
      }
    }
    // Session, profile and anything else: signed out
    res.writeHead(401).end(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }));
  })
  .listen(port, () => console.log(`fixture API on ${port}`));
