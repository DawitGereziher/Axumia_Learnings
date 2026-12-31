import 'reflect-metadata';
import { NotFoundException } from '@nestjs/common';
import {
  NewsletterService,
  SUBSCRIBE_MESSAGE,
  UNSUBSCRIBE_MESSAGE,
  normaliseEmail,
} from './newsletter.service';
import {
  NewsletterAdminController,
  NewsletterController,
} from './newsletter.controller';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '../identity/identity.decorators';

const TOKEN = 'a'.repeat(64);

function build(existing: unknown = null) {
  const prisma = {
    newsletterSubscriber: {
      findUnique: jest.fn().mockResolvedValue(existing),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const config = {
    get: (k: string) =>
      k === 'FRONTEND_URL' ? 'https://learn.example.test' : undefined,
  };
  return {
    svc: new NewsletterService(prisma as never, config as never),
    prisma,
  };
}

describe('NewsletterService.subscribe', () => {
  it('stores a new address lower-cased with consent time and a token', async () => {
    const { svc, prisma } = build();
    await expect(svc.subscribe('  Abebe@Example.COM ')).resolves.toEqual({
      message: SUBSCRIBE_MESSAGE,
    });
    const data = prisma.newsletterSubscriber.create.mock.calls[0][0].data;
    expect(data.email).toBe('abebe@example.com');
    expect(data.consent_at).toBeInstanceOf(Date);
    expect(data.unsubscribe_token).toMatch(/^[0-9a-f]{64}$/);
    expect(data.source).toBe('web_footer');
  });

  it('answers the same for an address already on the list and writes nothing', async () => {
    const { svc, prisma } = build({ id: 's1', unsubscribed_at: null });
    await expect(svc.subscribe('abebe@example.com')).resolves.toEqual({
      message: SUBSCRIBE_MESSAGE,
    });
    expect(prisma.newsletterSubscriber.create).not.toHaveBeenCalled();
    expect(prisma.newsletterSubscriber.update).not.toHaveBeenCalled();
  });

  it('re-subscribes an unsubscribed address with new consent and a new token', async () => {
    const { svc, prisma } = build({ id: 's1', unsubscribed_at: new Date() });
    await svc.subscribe('abebe@example.com', 'mobile');
    const data = prisma.newsletterSubscriber.update.mock.calls[0][0].data;
    expect(data.unsubscribed_at).toBeNull();
    expect(data.unsubscribe_token).toMatch(/^[0-9a-f]{64}$/);
    expect(data.source).toBe('mobile');
  });

  it('a simultaneous sign-up (unique clash) still gets the same answer', async () => {
    const { svc, prisma } = build();
    prisma.newsletterSubscriber.create.mockRejectedValue({ code: 'P2002' });
    await expect(svc.subscribe('a@b.io')).resolves.toEqual({
      message: SUBSCRIBE_MESSAGE,
    });
  });

  it('normalises addresses', () => {
    expect(normaliseEmail(' X@Y.Io ')).toBe('x@y.io');
  });
});

describe('NewsletterService.unsubscribe', () => {
  it('refuses a malformed or unknown token', async () => {
    const { svc } = build();
    await expect(svc.unsubscribe('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(svc.unsubscribe(undefined)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(svc.unsubscribe(TOKEN)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('marks the subscriber unsubscribed, and is idempotent', async () => {
    const { svc, prisma } = build({ id: 's1', unsubscribed_at: null });
    await expect(svc.unsubscribe(TOKEN)).resolves.toEqual({
      message: UNSUBSCRIBE_MESSAGE,
    });
    expect(prisma.newsletterSubscriber.update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: { unsubscribed_at: expect.any(Date) },
    });

    const again = build({ id: 's1', unsubscribed_at: new Date() });
    await expect(again.svc.unsubscribe(TOKEN)).resolves.toEqual({
      message: UNSUBSCRIBE_MESSAGE,
    });
    expect(again.prisma.newsletterSubscriber.update).not.toHaveBeenCalled();
  });
});

describe('NewsletterService.exportCsv', () => {
  it('exports current subscribers with escaped fields and unsubscribe links', async () => {
    const { svc, prisma } = build();
    prisma.newsletterSubscriber.findMany.mockResolvedValue([
      {
        email: '=cmd@x.io',
        consent_at: new Date('2026-12-01T10:00:00Z'),
        source: 'web_footer',
        unsubscribe_token: TOKEN,
      },
    ]);
    const csv = await svc.exportCsv();
    expect(prisma.newsletterSubscriber.findMany.mock.calls[0][0].where).toEqual(
      { unsubscribed_at: null },
    );
    expect(csv).toBe(
      'email,consent_at,source,unsubscribe_url\r\n' +
        `'=cmd@x.io,2026-12-01T10:00:00.000Z,web_footer,https://learn.example.test/newsletter/unsubscribe?token=${TOKEN}\r\n`,
    );
  });
});

describe('newsletter routes', () => {
  it('sign-up and unsubscribe are public; the export is admin-only', () => {
    const proto = NewsletterController.prototype as unknown as Record<
      string,
      object
    >;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, proto.subscribe)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, proto.unsubscribe)).toBe(true);
    expect(Reflect.getMetadata(ROLES_KEY, NewsletterAdminController)).toEqual([
      'admin',
    ]);
    expect(
      Reflect.getMetadata(IS_PUBLIC_KEY, NewsletterAdminController),
    ).toBeUndefined();
  });

  it('the controller passes the address and the query token through', async () => {
    const svc = {
      subscribe: jest.fn().mockResolvedValue({ message: SUBSCRIBE_MESSAGE }),
      unsubscribe: jest.fn().mockResolvedValue({}),
    };
    const controller = new NewsletterController(svc as never);
    await controller.subscribe({ email: 'a@b.io' });
    await controller.unsubscribe(TOKEN);
    expect(svc.subscribe).toHaveBeenCalledWith('a@b.io', undefined);
    expect(svc.unsubscribe).toHaveBeenCalledWith(TOKEN);
  });
});
