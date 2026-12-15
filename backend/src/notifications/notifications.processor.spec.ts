import { NotificationsProcessor } from './notifications.processor';
import { NotificationsService } from './notifications.service';
import {
  JOB_BID_ACCEPTED,
  JOB_BOOKING_CANCELLED,
  JOB_BOOKING_REJECTED,
  JOB_COURSE_PUBLISHED,
  JOB_PAYOUT_PROCESSED,
  JOB_WELCOME,
} from '../queue/queue.constants';

function service() {
  const config = {
    get: (k: string) =>
      ({ FRONTEND_URL: 'https://app.example.test', SMTP_USER: 'x' })[k],
  };
  const svc = new NotificationsService(config as never);
  const sent: Array<{ to: string; subject: string; html: string }> = [];
  jest
    .spyOn(svc, 'sendEmail')
    .mockImplementation((to: string, subject: string, html: string) => {
      sent.push({ to, subject, html });
      return Promise.resolve();
    });
  return { svc, sent };
}

describe('NotificationsProcessor email jobs (X-05)', () => {
  it.each([
    [JOB_WELCOME, { email: 'a@x.io', name: 'Abebe' }, /Welcome/],
    [
      JOB_COURSE_PUBLISHED,
      { email: 'a@x.io', courseTitle: '<b>Go</b>' },
      /Course Published/,
    ],
    [
      JOB_BID_ACCEPTED,
      { email: 'a@x.io', requestTitle: 'Calc' },
      /Bid Accepted/,
    ],
    [
      JOB_BOOKING_REJECTED,
      { email: 'a@x.io', slotTime: '2026-03-10T07:00:00Z', refunded: true },
      /declined/,
    ],
    [
      JOB_BOOKING_CANCELLED,
      { email: 'a@x.io', audience: 'instructor' },
      /cancelled/,
    ],
    [
      JOB_PAYOUT_PROCESSED,
      { email: 'a@x.io', amount: '98.00', currency: 'ETB' },
      /Payout Released/,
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
    await svc.notifyCoursePublished('a@x.io', '<script>x</script>');
    expect(sent[0].html).not.toContain('<script>');
    await svc.notifyBookingRejected('a@x.io', {
      slotTime: '2026-03-10T07:00:00Z',
    });
    expect(sent[1].html).toContain('10:00');
    expect(sent[1].html).toContain('EAT');
  });
});
