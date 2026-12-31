import { appRole, runsWorkers, workerOptions } from './app-role';

describe('APP_ROLE', () => {
  it('defaults to one process doing everything', () => {
    expect(appRole({})).toBe('all');
    expect(appRole({ APP_ROLE: 'nonsense' })).toBe('all');
    expect(runsWorkers({})).toBe(true);
  });

  it('keeps workers idle in API pods and running in worker pods', () => {
    expect(runsWorkers({ APP_ROLE: 'api' })).toBe(false);
    expect(runsWorkers({ APP_ROLE: 'worker' })).toBe(true);
  });

  it('passes worker options through with autorun set from the role', () => {
    const saved = process.env.APP_ROLE;
    process.env.APP_ROLE = 'api';
    try {
      expect(workerOptions({ concurrency: 1 })).toEqual({
        concurrency: 1,
        autorun: false,
      });
    } finally {
      if (saved === undefined) delete process.env.APP_ROLE;
      else process.env.APP_ROLE = saved;
    }
  });
});
