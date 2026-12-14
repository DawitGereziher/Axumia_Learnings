import { UnauthorizedException } from '@nestjs/common';
import { createHmac } from 'crypto';
import { WebhookGuard, constantTimeEquals } from './webhook.guard';

function guardWith(env: Record<string, string | undefined>) {
  const config = { get: (k: string) => env[k] } as any;
  return new WebhookGuard(config);
}

function ctx(req: any) {
  return { switchToHttp: () => ({ getRequest: () => req }) } as any;
}

describe('constantTimeEquals', () => {
  it('handles different lengths without throwing', () => {
    expect(constantTimeEquals('abc', 'abcdef')).toBe(false);
    expect(constantTimeEquals('same', 'same')).toBe(true);
  });
});

describe('WebhookGuard — Google', () => {
  const req = (token?: string) => ({
    path: '/api/webhooks/google',
    headers: token ? { 'x-goog-channel-token': token } : {},
  });

  it('rejects calls in production when no channel token is configured', () => {
    const guard = guardWith({ NODE_ENV: 'production' });
    expect(() => guard.canActivate(ctx(req('anything')))).toThrow(
      UnauthorizedException,
    );
  });

  it('allows unconfigured verification outside production', () => {
    const guard = guardWith({ NODE_ENV: 'development' });
    expect(guard.canActivate(ctx(req()))).toBe(true);
  });

  it('rejects a wrong token of a different length without throwing a TypeError', () => {
    const guard = guardWith({
      NODE_ENV: 'production',
      GOOGLE_WEBHOOK_CHANNEL_TOKEN: 'a-long-channel-token',
    });
    expect(() => guard.canActivate(ctx(req('x')))).toThrow(
      UnauthorizedException,
    );
  });

  it('accepts the configured token', () => {
    const guard = guardWith({
      NODE_ENV: 'production',
      GOOGLE_WEBHOOK_CHANNEL_TOKEN: 'tok-123',
    });
    expect(guard.canActivate(ctx(req('tok-123')))).toBe(true);
  });
});

describe('WebhookGuard — Zoom', () => {
  const secret = 'zoom-secret';
  it('accepts a valid signature and rejects a short one', () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const body = { event: 'meeting.started' };
    const sig =
      'v0=' +
      createHmac('sha256', secret)
        .update(`v0:${ts}:${JSON.stringify(body)}`)
        .digest('hex');
    const guard = guardWith({ ZOOM_WEBHOOK_SECRET: secret });
    const base = { path: '/api/webhooks/zoom', body };
    expect(
      guard.canActivate(
        ctx({
          ...base,
          headers: { 'x-zm-request-timestamp': ts, 'x-zm-signature': sig },
        }),
      ),
    ).toBe(true);
    expect(() =>
      guard.canActivate(
        ctx({
          ...base,
          headers: {
            'x-zm-request-timestamp': ts,
            'x-zm-signature': 'v0=short',
          },
        }),
      ),
    ).toThrow(UnauthorizedException);
  });
});
