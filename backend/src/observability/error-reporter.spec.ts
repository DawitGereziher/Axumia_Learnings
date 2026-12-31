import type { ErrorEvent } from '@sentry/node';
import { reportError, scrubEvent } from './error-reporter';
import { appMetrics } from './metrics';

describe('error reporting', () => {
  it('counts errors even when no DSN is set', async () => {
    reportError(new Error('boom'), { source: 'queue', queue: 'payouts' });
    const text = await appMetrics.registry.metrics();
    expect(text).toMatch(/app_errors_total\{source="queue"\} [1-9]/);
  });

  it('strips request data, breadcrumbs and everything about the user but the ID', () => {
    const event = scrubEvent({
      type: undefined,
      message: 'Failed for dawit@example.com',
      request: { headers: { cookie: 'session=1' }, url: 'https://x/?token=1' },
      breadcrumbs: [{ message: 'console line' }],
      user: { id: 'u1', email: 'dawit@example.com', ip_address: '1.2.3.4' },
      exception: { values: [{ type: 'Error', value: 'token=abcdef' }] },
      extra: { password: 'p' },
    } as ErrorEvent);
    expect(event.request).toBeUndefined();
    expect(event.breadcrumbs).toBeUndefined();
    expect(event.user).toEqual({ id: 'u1' });
    expect(event.message).toBe('Failed for d***@example.com');
    expect(event.exception?.values?.[0].value).toBe('token=[redacted]');
    expect(event.extra).toEqual({ password: '[redacted]' });
  });
});
