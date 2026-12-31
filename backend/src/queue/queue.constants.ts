// BullMQ queue name constants — import these wherever you dispatch jobs

export const QUEUE_NOTIFICATIONS = 'notifications';
export const QUEUE_TRANSCODING = 'transcoding';
export const QUEUE_PAYOUTS = 'payouts';
export const QUEUE_HELP_SESSIONS = 'help-sessions';
export const QUEUE_INTEGRATIONS = 'integrations';
export const QUEUE_PRIVACY = 'privacy';
export const QUEUE_BOOKINGS = 'bookings';
export const QUEUE_REACH = 'reach';
export const QUEUE_INSIGHTS = 'insights';

/** Every queue registered in QueueModule; admin monitoring and retry cover all of them. */
export const ALL_QUEUES = [
  QUEUE_NOTIFICATIONS,
  QUEUE_TRANSCODING,
  QUEUE_PAYOUTS,
  QUEUE_HELP_SESSIONS,
  QUEUE_INTEGRATIONS,
  QUEUE_PRIVACY,
  QUEUE_BOOKINGS,
  QUEUE_REACH,
  QUEUE_INSIGHTS,
] as const;
export type QueueName = (typeof ALL_QUEUES)[number];

export const JOB_BOOKINGS_AUTO_COMPLETE = 'bookings_auto_complete';

// Reach queue (phase D): review reminders by Telegram and SMS
export const JOB_REACH_REMINDERS = 'reach_reminders';

// Insights queue (phase H): daily totals, reminders for stopped courses, managers' Monday note
export const JOB_INSIGHTS_DAILY = 'insights_daily';

// Integrations queue (phase 5): xAPI forwarding, LTI scores, clean-up
export const JOB_INTEGRATIONS_DRAIN = 'integrations_drain';
export const JOB_INTEGRATIONS_SWEEP = 'integrations_sweep';

// Job type names within the notifications queue
export const JOB_EMAIL = 'send_email';
export const JOB_SMS = 'send_sms';
export const JOB_BOOKING_NEW = 'booking_new';
export const JOB_BOOKING_CONFIRMED = 'booking_confirmed';
export const JOB_BOOKING_REMINDER_24H = 'booking_reminder_24h';
export const JOB_BOOKING_REMINDER_1H = 'booking_reminder_1h';
export const JOB_PAYMENT_RECEIVED = 'payment_received';
export const JOB_PAYOUT_PROCESSED = 'payout_processed';
export const JOB_WELCOME = 'welcome';
export const JOB_COURSE_PUBLISHED = 'course_published';
export const JOB_BID_ACCEPTED = 'bid_accepted';
export const JOB_BOOKING_REJECTED = 'booking_rejected';
export const JOB_BOOKING_CANCELLED = 'booking_cancelled';
export const JOB_NOTIFICATION_DIGEST = 'notification_digest';
export const JOB_NOTIFY_EVENT = 'notify_event';
export const JOB_TRANSCODE_LESSON = 'transcode_lesson';
