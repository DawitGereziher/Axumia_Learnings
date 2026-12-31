import { generateKeyPairSync } from 'crypto';
import { PushService } from './push.service';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ACCOUNT = JSON.stringify({
  project_id: 'axumia-test',
  client_email: 'push@axumia-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});

function setup(
  env: Record<string, string> = { FCM_SERVICE_ACCOUNT_JSON: ACCOUNT },
) {
  const devices = [
    { id: 'd1', token: 'tok-aaaaaaaaaaaaaaaaaaaa' },
    { id: 'd2', token: 'tok-bbbbbbbbbbbbbbbbbbbb' },
  ];
  const prisma = {
    pushDevice: {
      findMany: jest.fn().mockResolvedValue(devices),
      delete: jest.fn().mockResolvedValue({}),
    },
  };
  const svc = new PushService(
    prisma as never,
    { get: (k: string) => env[k] } as never,
  );
  const calls: Array<{ url: string; body: string }> = [];
  svc.http = jest.fn((url: string, init?: { body?: string }) => {
    const body = init?.body ?? '';
    calls.push({ url, body });
    if (url.includes('oauth2')) {
      return Promise.resolve(
        new Response(JSON.stringify({ access_token: 'at', expires_in: 3600 })),
      );
    }
    const gone = body.includes('tok-bbbb');
    return Promise.resolve(
      new Response(gone ? '{"error":{"status":"NOT_FOUND"}}' : '{}', {
        status: gone ? 404 : 200,
      }),
    );
  }) as unknown as typeof fetch;
  return { svc, prisma, calls };
}

describe('PushService (part 8)', () => {
  it('is off without a service account and sends nothing', async () => {
    const { svc, calls } = setup({});
    expect(svc.enabled).toBe(false);
    expect(
      await svc.sendToUser('u1', { type: 'x', title: 't', body: 'b' }),
    ).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('signs a token, sends to each device and forgets removed ones', async () => {
    const { svc, prisma, calls } = setup();
    const sent = await svc.sendToUser('u1', {
      type: 'payout_processed',
      title: 'T',
      body: 'B',
      link: '/x',
    });
    expect(sent).toBe(1);
    expect(calls[0].url).toContain('oauth2.googleapis.com');
    expect(calls[0].body).toContain('assertion=');
    expect(calls[1].url).toContain('/projects/axumia-test/messages:send');
    expect(
      (JSON.parse(calls[1].body) as { message: { data: unknown } }).message
        .data,
    ).toEqual({
      type: 'payout_processed',
      link: '/x',
    });
    expect(prisma.pushDevice.delete).toHaveBeenCalledWith({
      where: { id: 'd2' },
    });
  });

  it('reuses the access token', async () => {
    const { svc, calls } = setup();
    await svc.sendToUser('u1', { type: 'x', title: 't', body: 'b' });
    await svc.sendToUser('u1', { type: 'x', title: 't', body: 'b' });
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1);
  });
});
