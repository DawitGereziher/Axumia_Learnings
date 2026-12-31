import { EventEmitter } from 'events';
import { AppLogger } from './app-logger';
import { httpObservability, routeLabel } from './http-observability';
import { AppMetrics } from './metrics';
import { currentRequestId } from './request-context';

function fakeExchange(overrides: Record<string, unknown> = {}) {
  const req = {
    method: 'GET',
    path: '/api/courses/abc',
    baseUrl: '',
    headers: {} as Record<string, string>,
    ...overrides,
  };
  const headers: Record<string, string> = {};
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200,
    headersSent: true,
    writableFinished: true,
    headers,
    setHeader: (k: string, v: string) => {
      headers[k] = v;
    },
  });
  return { req, res };
}

function setup() {
  const lines: Record<string, unknown>[] = [];
  const logger = new AppLogger({
    format: 'json',
    level: 'info',
    write: (l) => lines.push(JSON.parse(l) as Record<string, unknown>),
  });
  const metrics = new AppMetrics();
  return { lines, metrics, middleware: httpObservability(logger, metrics) };
}

describe('httpObservability', () => {
  it('sets the request ID, runs the route inside it and logs one access line', async () => {
    const { lines, metrics, middleware } = setup();
    const { req, res } = fakeExchange({
      headers: { 'x-request-id': 'edge-12345678' },
    });
    let seen: string | undefined;
    middleware(req as never, res as never, () => {
      seen = currentRequestId();
    });
    (req as Record<string, unknown>).route = { path: '/api/courses/:id' };
    (req as Record<string, unknown>).user = { id: 'user-1', email: 'a@b.co' };
    res.emit('finish');
    res.emit('close');

    expect(seen).toBe('edge-12345678');
    expect(res.headers['X-Request-Id']).toBe('edge-12345678');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'info',
      context: 'http',
      requestId: 'edge-12345678',
      method: 'GET',
      route: '/api/courses/:id',
      status: 200,
      userId: 'user-1',
    });
    expect(JSON.stringify(lines[0])).not.toContain('a@b.co');
    const text = await metrics.registry.metrics();
    expect(text).toContain(
      'http_request_duration_seconds_count{method="GET",route="/api/courses/:id",status="200"} 1',
    );
  });

  it('logs server errors at error level and skips health probes', () => {
    const { lines, middleware } = setup();
    const probe = fakeExchange({ path: '/health/ready' });
    middleware(probe.req as never, probe.res as never, () => undefined);
    probe.res.emit('finish');

    const failing = fakeExchange();
    failing.res.statusCode = 502;
    middleware(failing.req as never, failing.res as never, () => undefined);
    failing.res.emit('finish');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'error',
      status: 502,
      route: 'other',
    });
  });

  it('records a client that hung up as 499', () => {
    const { lines, middleware } = setup();
    const { req, res } = fakeExchange();
    res.headersSent = false;
    res.writableFinished = false;
    middleware(req as never, res as never, () => undefined);
    res.emit('close');
    expect(lines[0]).toMatchObject({ status: 499, aborted: true });
  });
});

describe('routeLabel', () => {
  it('uses the route pattern, never the raw path', () => {
    expect(
      routeLabel(
        { baseUrl: '/auth', route: { path: '/verify-email' } } as never,
        200,
      ),
    ).toBe('/auth/verify-email');
    expect(routeLabel({ path: '/api/nope?token=1' } as never, 404)).toBe(
      'not_found',
    );
  });
});
