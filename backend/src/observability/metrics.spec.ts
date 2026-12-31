import { AppMetrics, metricsAccess, metricsHandler } from './metrics';

describe('metricsAccess', () => {
  const token = 't'.repeat(40);

  it('needs the bearer token when METRICS_TOKEN is set', () => {
    const env = { METRICS_TOKEN: token, NODE_ENV: 'production' };
    expect(metricsAccess(`Bearer ${token}`, env)).toBe('allow');
    expect(metricsAccess(`bearer ${token}`, env)).toBe('allow');
    expect(metricsAccess('Bearer wrong', env)).toBe('deny');
    expect(metricsAccess(undefined, env)).toBe('deny');
  });

  it('is open in development and off in production without a token', () => {
    expect(metricsAccess(undefined, { NODE_ENV: 'development' })).toBe('allow');
    expect(metricsAccess(undefined, { NODE_ENV: 'production' })).toBe('off');
  });
});

describe('metricsHandler', () => {
  function call(
    metrics: AppMetrics,
    authorization?: string,
    beforeScrape?: () => Promise<void>,
  ) {
    interface FakeResponse {
      statusCode: number;
      headers: Record<string, string>;
      body: unknown;
      status(code: number): FakeResponse;
      setHeader(k: string, v: string): void;
      send(b: unknown): void;
      end(): void;
    }
    const res: FakeResponse = {
      statusCode: 200,
      headers: {},
      body: undefined,
      status: (code) => {
        res.statusCode = code;
        return res;
      },
      setHeader: (k, v) => {
        res.headers[k] = v;
      },
      send: (b) => {
        res.body = b;
      },
      end: () => undefined,
    };
    const next = jest.fn();
    const req = { method: 'GET', path: '/', headers: { authorization } };
    return metricsHandler(metrics, beforeScrape)(
      req as never,
      res as never,
      next,
    ).then(() => ({ res, next }));
  }

  afterEach(() => {
    delete process.env.METRICS_TOKEN;
  });

  it('serves the Prometheus text format and refreshes queue values first', async () => {
    process.env.METRICS_TOKEN = 'x'.repeat(40);
    const metrics = new AppMetrics();
    metrics.paymentVerifications.inc({ outcome: 'success' });
    const refresh = jest.fn(async () => {
      metrics.queueJobs.set({ queue: 'notifications', state: 'waiting' }, 3);
    });
    const { res } = await call(metrics, `Bearer ${'x'.repeat(40)}`, refresh);
    expect(refresh).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(res.headers['Content-Type']).toMatch(/text\/plain/);
    expect(String(res.body)).toContain(
      'payment_verifications_total{outcome="success"} 1',
    );
    expect(String(res.body)).toContain(
      'queue_jobs{queue="notifications",state="waiting"} 3',
    );
  });

  it('answers 401 without the token', async () => {
    process.env.METRICS_TOKEN = 'x'.repeat(40);
    const { res } = await call(new AppMetrics());
    expect(res.statusCode).toBe(401);
    expect(res.body).toBeUndefined();
  });
});
