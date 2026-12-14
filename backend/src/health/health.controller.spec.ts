import { HealthController } from './health.controller';

function makeRes() {
  return {
    statusCode: 200,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
  } as any;
}

describe('HealthController', () => {
  const okPrisma = {
    $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
  } as any;
  const badPrisma = {
    $queryRaw: jest.fn().mockRejectedValue(new Error('down')),
  } as any;
  const okQueue = { getJobCounts: jest.fn().mockResolvedValue({}) } as any;
  const badQueue = {
    getJobCounts: jest.fn().mockRejectedValue(new Error('down')),
  } as any;

  it('liveness never touches dependencies', () => {
    const controller = new HealthController(badPrisma, badQueue);
    badPrisma.$queryRaw.mockClear();
    expect(controller.live().status).toBe('ok');
    expect(badPrisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('readiness is 200 when database and Redis are up', async () => {
    const res = makeRes();
    const body = await new HealthController(okPrisma, okQueue).ready(res);
    expect(res.statusCode).toBe(200);
    expect(body.services).toEqual({
      database: 'connected',
      redis: 'connected',
    });
  });

  it('readiness is 503 when the database is down', async () => {
    const res = makeRes();
    const body = await new HealthController(badPrisma, okQueue).ready(res);
    expect(res.statusCode).toBe(503);
    expect(body.status).toBe('unavailable');
  });

  it('readiness is 503 when Redis is down', async () => {
    const res = makeRes();
    await new HealthController(okPrisma, badQueue).check(res);
    expect(res.statusCode).toBe(503);
  });
});
