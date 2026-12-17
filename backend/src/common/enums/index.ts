// ─────────────────────────────────────────────────────────────────────────────
// Central enums — single source of truth for all status/type string literals
// ─────────────────────────────────────────────────────────────────────────────

export enum CourseStatus {
  DRAFT = 'draft',
  PUBLISHED = 'published',
  ARCHIVED = 'archived',
}

export enum KycStatus {
  PENDING = 'pending',
  SUBMITTED = 'submitted',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

export enum TransactionStatus {
  PENDING = 'pending',
  PAID = 'paid',
  FAILED = 'failed',
  ABANDONED = 'abandoned',
  PARTIALLY_REFUNDED = 'partially_refunded',
  REFUNDED = 'refunded',
}

/** Transactions whose money was received (and may be partly or wholly refunded). */
export const SETTLED_TRANSACTION_STATUSES: readonly string[] = [
  TransactionStatus.PAID,
  TransactionStatus.PARTIALLY_REFUNDED,
  TransactionStatus.REFUNDED,
];

export enum BookingStatus {
  AWAITING_PAYMENT = 'awaiting_payment',
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
  NO_SHOW = 'no_show',
}

export enum UserRole {
  STUDENT = 'student',
  INSTRUCTOR = 'instructor',
  ADMIN = 'admin',
}

export enum PayoutStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  PAID = 'paid',
  FAILED = 'failed',
  REJECTED = 'rejected',
}

export enum RefundStatus {
  PENDING = 'pending',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
}

export enum HelpRequestStatus {
  OPEN = 'open',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

export enum HelpBidStatus {
  PENDING = 'pending',
  ACCEPTED = 'accepted',
  REJECTED = 'rejected',
}

export enum HelpSessionStatus {
  AWAITING_PAYMENT = 'awaiting_payment',
  SCHEDULED = 'scheduled',
  IN_PROGRESS = 'in_progress',
  HELPER_COMPLETED = 'helper_completed',
  COMPLETED = 'completed',
  DISPUTED = 'disputed',
  CANCELLED = 'cancelled',
}

export enum PayoutMethod {
  TELEBIRR = 'telebirr',
  CBE_BIRR = 'cbe_birr',
  BANK_TRANSFER = 'bank_transfer',
}

export enum MaterialType {
  PDF = 'pdf',
  DOCUMENT = 'document',
  LINK = 'link',
  ZIP = 'zip',
  IMAGE = 'image',
  OTHER = 'other',
}

export enum PriceRange {
  FREE = 'free',
  UNDER_500 = 'under500',
  BETWEEN_500_2000 = '500to2000',
  OVER_2000 = 'over2000',
}

export enum SortOrder {
  NEWEST = 'newest',
  PRICE_ASC = 'price_asc',
  PRICE_DESC = 'price_desc',
  POPULAR = 'popular',
}
