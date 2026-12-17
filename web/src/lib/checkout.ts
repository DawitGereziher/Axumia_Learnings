import { authFetch, hasSession } from './auth';
import { paymentsApi } from './api';

export type PayableEntityType = 'course' | 'booking' | 'help_session';

export interface InitiateCheckoutOptions {
  entityType: PayableEntityType;
  entityId: string;
  isFree?: boolean;
  /** Course coupon code, applied and reserved by the server at checkout. */
  couponCode?: string;
  /** Redirect automatically to Chapa gateway URL when received (defaults to true) */
  autoRedirect?: boolean;
  onSuccess?: (result: { enrolledDirectly?: boolean; checkoutUrl?: string; txRef?: string }) => void;
  onError?: (error: Error) => void;
}

export interface CheckoutResult {
  checkoutUrl?: string;
  txRef?: string;
  enrolledDirectly?: boolean;
}

/**
 * Standardized Unified Checkout Client
 *
 * Implements bank-grade payment initiation across all payable entities in AXumia:
 * 1. Courses (free direct enrollment or Chapa checkout)
 * 2. 1-on-1 Tutoring Bookings (Chapa checkout holding slot)
 * 3. Help Requests / Sessions (Chapa escrow checkout holding funds until completion)
 */
export async function initiateUnifiedCheckout(options: InitiateCheckoutOptions): Promise<CheckoutResult> {
  const { entityType, entityId, isFree = false, couponCode, autoRedirect = true, onSuccess, onError } = options;

  const signedIn = hasSession();
  if (!signedIn) {
    if (typeof window !== 'undefined') {
      const currentPath = window.location.pathname + window.location.search;
      window.location.href = `/login?redirect=${encodeURIComponent(currentPath)}`;
    }
    const err = new Error('Authentication required to proceed with checkout.');
    onError?.(err);
    throw err;
  }

  try {
    // ── Free Course Bypass ─────────────────────────────────────────────────────
    if (entityType === 'course' && isFree) {
      const res = await authFetch(`/api/courses/${entityId}/enroll-free`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Free enrollment failed. Please try again.');
      }

      const result: CheckoutResult = { enrolledDirectly: true };
      onSuccess?.(result);
      return result;
    }

    // ── Paid Entity Checkout via Chapa Gateway ─────────────────────────────────
    const key = checkoutKey(entityType, entityId, couponCode);
    const opts = { couponCode: couponCode || undefined, idempotencyKey: key };
    let res;
    try {
      if (entityType === 'course') res = await paymentsApi.initiateCourse(entityId, opts);
      else if (entityType === 'booking') res = await paymentsApi.initiateBooking(entityId, opts);
      else if (entityType === 'help_session') res = await paymentsApi.initiateHelpSession(entityId, opts);
      else throw new Error(`Unsupported payment entity type: ${entityType}`);
    } catch (err) {
      // An expired or mismatched key will never succeed; the next click starts afresh.
      forgetCheckoutKey(entityType, entityId, couponCode);
      throw err;
    }

    if (res.enrolledDirectly) {
      forgetCheckoutKey(entityType, entityId, couponCode);
      const direct: CheckoutResult = { enrolledDirectly: true, txRef: res.txRef, checkoutUrl: res.checkoutUrl };
      onSuccess?.(direct);
      if (autoRedirect && typeof window !== 'undefined' && res.checkoutUrl) window.location.href = res.checkoutUrl;
      return direct;
    }
    const checkoutUrl = res.checkoutUrl;
    const txRef = res.txRef;

    if (!checkoutUrl) {
      throw new Error('Payment gateway did not provide a valid checkout URL.');
    }

    const result: CheckoutResult = { checkoutUrl, txRef };
    onSuccess?.(result);

    if (autoRedirect && typeof window !== 'undefined') {
      window.location.href = checkoutUrl;
    }

    return result;
  } catch (err: any) {
    const error = err instanceof Error ? err : new Error(err?.message || 'Payment processing failed');
    onError?.(error);
    throw error;
  }
}

// ── Idempotency keys ───────────────────────────────────────────────────────────
// One key per item (and coupon) for a short while, so a double click, a retry after a
// network error or a reload reuses the same checkout instead of opening a second one.

const KEY_TTL_MS = 25 * 60 * 1000;

function storageName(type: string, id: string, coupon?: string) {
  return `axm-checkout:${type}:${id}:${(coupon || '').trim().toUpperCase()}`;
}

function newKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function checkoutKey(type: string, id: string, coupon?: string): string {
  if (typeof window === 'undefined') return newKey();
  const name = storageName(type, id, coupon);
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(name) || 'null') as { key: string; at: number } | null;
    if (saved && Date.now() - saved.at < KEY_TTL_MS) return saved.key;
    const key = newKey();
    window.sessionStorage.setItem(name, JSON.stringify({ key, at: Date.now() }));
    return key;
  } catch {
    return newKey();
  }
}

export function forgetCheckoutKey(type: string, id: string, coupon?: string) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(storageName(type, id, coupon));
  } catch {
    // Storage unavailable (private mode); nothing to forget.
  }
}
