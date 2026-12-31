export const CONTEXT_TYPES = ['course', 'booking', 'help_request'] as const;
export type ContextType = (typeof CONTEXT_TYPES)[number];

export const MESSAGE_REPORT_REASONS = [
  'harassment',
  'spam',
  'scam',
  'inappropriate',
  'off_platform_payment',
  'other',
] as const;

/** Messages one person can send in an hour, across all conversations. */
export const MESSAGES_PER_HOUR = 60;
/** New conversations one person can start in a day. */
export const CONVERSATIONS_PER_DAY = 20;
export const MESSAGE_MAX_LENGTH = 4000;
export const PAGE_SIZE = 30;
