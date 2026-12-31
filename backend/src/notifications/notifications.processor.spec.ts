import { NotificationsProcessor } from './notifications.processor';
import { NotificationsService } from './notifications.service';
import { NotificationPreferencesService } from './preferences/notification-preferences.service';
import {
  JOB_BID_ACCEPTED,
  JOB_BOOKING_CANCELLED,
  JOB_BOOKING_REJECTED,
  JOB_COURSE_PUBLISHED,
  JOB_PAYOUT_PROCESSED,
  JOB_WELCOME,
} from '../queue/queue.constants';

const CONFIG: Record<string, string> = {
  FRONTEND_URL: 'https://app.example.test',
  SMTP_USER: 'x',
  JWT_SECRET: 'test-secret-0123456789abcdef0123456789abcdef',
};

function service(
  user: {
    id: string;
    locale?: string | null;
    time_zone?: string | null;
  } | null = { id: 'u1', locale: null, time_zone: null },
  settings: { email_off: string[] } | null = null,
) {
  const config = { get: (k: string) => CONFIG[k] };
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(user) },
    notificationSetting: {
      findUnique: jest
        .fn()
        .mockResolvedValue(
          settings ? { ...settings, push_off: [], digest: 'off' } : null,
        ),
    },
  };
  const prefs = new NotificationPreferencesService(
    prisma as never,
    config as never,
  );
  const svc = new NotificationsService(config as never, prisma as never, prefs);
  const sent: Array<{
    to: string;
    subject: string;
    html: string;
    opts: Record<string, unknown>;
  }> = [];
  jest
    .spyOn(svc, 'sendEmail')
    .mockImplementation((to, subject, html, opts = {}) => {
      sent.push({ to, subject, html, opts: opts as Record<string, unknown> });
      return Promise.resolve();
    });
  return { svc, sent, prefs };
}

describe('NotificationsProcessor email jobs (X-05, part 8)', () => {
  it.each([
    [JOB_WELCOME, { email: 'a@x.io', name: 'Abebe' }, /Welcome/],
    [
      JOB_COURSE_PUBLISHED,
      { email: 'a@x.io', courseTitle: '<b>Go</b>' },
      /Course published/,
    ],
    [JOB_BID_ACCEPTED, { email: 'a@x.io', requestTitle: 'Calc' }, /accepted/i],
    [
      JOB_BOOKING_REJECTED,
      { email: 'a@x.io', slotTime: '2026-03-10T07:00:00Z', refunded: true },
      /declined/,
    ],
    [
      JOB_BOOKING_CANCELLED,
      { email: 'a@x.io', audience: 'instructor' },
      /cancel/i,
    ],
    [
      JOB_PAYOUT_PROCESSED,
      { email: 'a@x.io', amount: '98.00', currency: 'ETB' },
      /payout/i,
    ],
  ])('%s sends one email', async (name, data, subject) => {
    const { svc, sent } = service();
    const processor = new NotificationsProcessor(svc);
    await processor.process({ name, data, id: '1' } as never);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('a@x.io');
    expect(sent[0].subject).toMatch(subject);
  });

  it('escapes titles in HTML and shows slot times in EAT', async () => {
    const { svc, sent } = service();
    await svc.sendEvent('a@x.io', 'course_published', {
      title: '<script>x</script>',
    });
    expect(
      svc.renderBody({
        title: 't',
        body: 'b',
        subject: 's',
        paragraphs: ['<script>x</script>'],
      }),
    ).not.toContain('<script>');
    expect(sent[0].html).not.toContain('<script>');
    await svc.sendEvent('a@x.io', 'booking_rejected', {
      slot: '2026-03-10T07:00:00Z',
    });
    expect(sent[1].html).toContain('10:00');
    expect(sent[1].html).toContain('EAT');
  });

  it('writes the email in Amharic for an Amharic reader', async () => {
    const { svc, sent } = service({ id: 'u1', locale: 'am', time_zone: null });
    await svc.sendEvent('a@x.io', 'payout_processed', {
      amount: '98.00',
      currency: 'ETB',
    });
    expect(sent[0].subject).toMatch(/[\u1200-\u137F]/);
    expect(sent[0].opts.locale).toBe('am');
  });

  it('skips the email when the reader turned the category off', async () => {
    const { svc, sent } = service(undefined, { email_off: ['payouts'] });
    const result = await svc.sendEvent('a@x.io', 'payout_processed', {
      amount: '1',
      currency: 'ETB',
    });
    expect(result).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it('never skips account emails, which carry no unsubscribe link', async () => {
    const { svc, sent } = service(undefined, { email_off: ['bookings'] });
    await svc.sendEvent('a@x.io', 'welcome', { name: 'A' });
    expect(sent).toHaveLength(1);
    expect(sent[0].opts.headers).toBeUndefined();
  });

  it('adds one-click unsubscribe headers that the token check accepts', async () => {
    const { svc, sent, prefs } = service();
    await svc.sendEvent('a@x.io', 'bid_accepted', { request: 'Calc' });
    const headers = sent[0].opts.headers as Record<string, string>;
    expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    const token = decodeURIComponent(
      /token=([^>]+)>/.exec(headers['List-Unsubscribe'])![1],
    );
    expect(prefs.unsubscribeToken('u1', 'help')).toBe(token);
  });

  it('wraps every email in a layout in the reader language with a settings link', () => {
    const { svc } = service();
    const html = svc.renderLayout('Hi', '<p>x</p>', { locale: 'am' });
    expect(html).toContain('<html lang="am"');
    expect(html).toContain('https://app.example.test/notifications/settings');
    expect(html).toContain('AXUMIA');
  });
});
