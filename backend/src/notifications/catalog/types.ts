/**
 * Every notification the platform sends to a learner or instructor, in one place, so each one
 * can be written in the reader's language and filed under a category they can turn off
 * (platform checklist part 8).
 */

/** Categories people can turn off per channel. `account` can't be turned off. */
export const NOTIFICATION_CATEGORIES = [
  'bookings',
  'payments',
  'payouts',
  'courses',
  'help',
  'messages',
] as const;
export type NotificationCategory =
  (typeof NOTIFICATION_CATEGORIES)[number] | 'account';

export interface EventParams {
  welcome: { name?: string };
  payment_received: { amount: string; currency: string; item?: string };
  refund_sent: { amount: string; currency: string };
  refund_started: { amount: string; currency: string };
  booking_requested: { student?: string };
  booking_confirmed: { slot?: string };
  booking_rejected: { slot?: string; reason?: string; refunded?: boolean };
  booking_cancelled: { slot?: string; refunded?: boolean };
  booking_cancelled_notice: { slot?: string };
  session_reminder: { when: '24h' | '1h' };
  bid_accepted: { request?: string };
  course_published: { title: string };
  payout_processed: { amount: string; currency: string };
  payout_failed: { amount: string; reason?: string };
  kyc_submitted: Record<string, never>;
  kyc_approved: Record<string, never>;
  kyc_rejected: { reason?: string };
  review_received: { course: string; rating: number };
  review_hidden: { course: string; reason?: string };
  qa_question_asked: { course: string; question: string };
  qa_question_answered: { question: string; by_instructor?: boolean };
  booking_rescheduled: { slot?: string; from_slot?: string; student?: string };
  help_session_disputed: { request: string };
  help_dispute_resolved: {
    request: string;
    outcome: 'release' | 'refund';
    note?: string;
  };
  message_received: { sender: string };
  org_course_assigned: { org: string; course: string };
  cohort_class_scheduled: { cohort: string; title: string; when: string };
  cohort_review_received: { assignment: string };
  learning_nudge: { course: string };
  org_stalled_digest: { org: string; count: number };
}
export type NotificationEvent = keyof EventParams;

export const EVENT_CATEGORY: Record<NotificationEvent, NotificationCategory> = {
  welcome: 'account',
  payment_received: 'payments',
  refund_sent: 'payments',
  refund_started: 'payments',
  booking_requested: 'bookings',
  booking_confirmed: 'bookings',
  booking_rejected: 'bookings',
  booking_cancelled: 'bookings',
  booking_cancelled_notice: 'bookings',
  session_reminder: 'bookings',
  bid_accepted: 'help',
  course_published: 'courses',
  payout_processed: 'payouts',
  payout_failed: 'payouts',
  kyc_submitted: 'account',
  kyc_approved: 'account',
  kyc_rejected: 'account',
  review_received: 'courses',
  // A moderation notice is always sent, like other account messages
  review_hidden: 'account',
  qa_question_asked: 'courses',
  qa_question_answered: 'courses',
  booking_rescheduled: 'bookings',
  // Money is held on a dispute, so both notices always go out
  help_session_disputed: 'account',
  help_dispute_resolved: 'account',
  message_received: 'messages',
  org_course_assigned: 'courses',
  cohort_class_scheduled: 'courses',
  cohort_review_received: 'courses',
  learning_nudge: 'courses',
  org_stalled_digest: 'courses',
};

/** One notification written out: inbox and push use title and body, email the rest too. */
export interface RenderedMessage {
  /** Inbox title, push title and email heading */
  title: string;
  /** Inbox and push text, one or two sentences */
  body: string;
  subject: string;
  /** Email paragraphs, plain text (the email layout escapes them) */
  paragraphs: string[];
  /** Email button: a path inside the web app, or a full https address given by the platform */
  cta?: { label: string; href: string };
}

export type Catalog = {
  [E in NotificationEvent]: (p: EventParams[E]) => RenderedMessage;
};

/** Words the email layout and digest need, per language. */
export interface LayoutStrings {
  footerWhy: string;
  manage: string;
  unsubscribe: (category: string) => string;
  categoryName: Record<NotificationCategory, string>;
  digestSubject: (count: number) => string;
  digestTitle: string;
  digestIntro: (count: number) => string;
  digestOpen: string;
}
