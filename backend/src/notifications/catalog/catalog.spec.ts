import { am } from './am';
import { en } from './en';
import {
  EVENT_CATEGORY,
  formatSlot,
  localiseParams,
  notificationLocale,
  renderNotification,
  type NotificationEvent,
} from '.';

const SAMPLE: { [E in NotificationEvent]: Parameters<(typeof en)[E]>[0] } = {
  welcome: { name: 'Abebe' },
  payment_received: { amount: '100', currency: 'ETB', item: 'Maths' },
  refund_sent: { amount: '100', currency: 'ETB' },
  refund_started: { amount: '100', currency: 'ETB' },
  booking_requested: { student: 'Abebe' },
  booking_confirmed: { slot: 'Mar 10' },
  booking_rejected: { slot: 'Mar 10', reason: 'busy', refunded: true },
  booking_cancelled: { slot: 'Mar 10', refunded: true },
  booking_cancelled_notice: { slot: 'Mar 10' },
  session_reminder: { when: '1h' },
  bid_accepted: { request: 'Calc' },
  course_published: { title: 'Go' },
  payout_processed: { amount: '98', currency: 'ETB' },
  payout_failed: { amount: '98', reason: 'bank' },
  kyc_submitted: {},
  kyc_approved: {},
  kyc_rejected: { reason: 'The ID photo is blurred' },
  review_received: { course: 'Intro to Ge’ez', rating: 4 },
  review_hidden: {
    course: 'Intro to Ge’ez',
    reason: 'It shared a phone number',
  },
  qa_question_asked: {
    course: 'Intro to Ge’ez',
    question: 'What does ፊደል mean?',
  },
  qa_question_answered: {
    question: 'What does ፊደል mean?',
    by_instructor: true,
  },
  booking_rescheduled: {
    slot: '2026-12-30T07:00:00Z',
    from_slot: '2026-12-29T07:00:00Z',
    student: 'Abebe',
  },
  help_session_disputed: { request: 'Calculus homework' },
  help_dispute_resolved: {
    request: 'Calculus homework',
    outcome: 'refund',
    note: 'The session did not take place',
  },
  message_received: { sender: 'Abebe' },
  org_course_assigned: {
    org: 'Ethio Telecom',
    course: 'Amharic for Beginners',
  },
  cohort_class_scheduled: {
    cohort: 'Grade 12 maths, March',
    title: 'Limits revision',
    when: '2030-03-04 18:00',
  },
  cohort_review_received: { assignment: 'Essay 1' },
  learning_nudge: { course: 'Excel basics' },
  org_stalled_digest: { org: 'Bole School', count: 3 },
};

describe('notification catalog (part 8)', () => {
  it('has every event in English and Amharic with a category', () => {
    for (const event of Object.keys(EVENT_CATEGORY) as NotificationEvent[]) {
      expect(en[event]).toBeDefined();
      expect(am[event]).toBeDefined();
      for (const locale of ['en', 'am']) {
        const m = renderNotification(event, SAMPLE[event] as never, locale);
        expect(m.title.length).toBeGreaterThan(0);
        expect(m.body.length).toBeGreaterThan(0);
        expect(m.subject.length).toBeGreaterThan(0);
        expect(m.paragraphs.length).toBeGreaterThan(0);
        if (m.cta) expect(m.cta.href.startsWith('/')).toBe(true);
      }
      expect(
        renderNotification(event, SAMPLE[event] as never, 'am').title,
      ).toMatch(/[\u1200-\u137F]/);
    }
  });

  it('falls back to English for other languages', () => {
    expect(notificationLocale('om')).toBe('en');
    expect(notificationLocale('am-ET')).toBe('am');
  });

  it('cuts long text so one title cannot flood a message', () => {
    const m = renderNotification(
      'course_published',
      { title: 'x'.repeat(5000) },
      'en',
    );
    expect(m.body.length).toBeLessThan(600);
  });

  it('shows slot times in the reader zone, East Africa Time by default', () => {
    expect(formatSlot('2026-03-10T07:00:00Z')).toMatch(/10:00.*\(EAT\)/);
    expect(formatSlot('2026-03-10T07:00:00Z', 'en', 'Europe/London')).toMatch(
      /07:00.*Europe\/London/,
    );
    expect(localiseParams({ slot: 'already text' }, 'en')).toEqual({
      slot: 'already text',
    });
  });
});
