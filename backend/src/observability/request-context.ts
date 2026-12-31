import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';

/**
 * Per-request context, available anywhere in the call chain of one HTTP request (or one queue
 * job) without passing it through every function. The logger reads it so every line written
 * while serving a request carries that request's ID.
 */
export interface RequestContext {
  requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function currentContext(): RequestContext | undefined {
  return storage.getStore();
}

export function currentRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}

/** Letters, digits and `-_.:` only, 8 to 128 characters: what a proxy or client would send. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9_.:-]{8,128}$/;

/**
 * Keeps a caller's `X-Request-Id` when it is safe to echo into logs and headers (so one ID
 * follows a request from the load balancer or the app through the API), otherwise makes a new
 * one. Anything else, such as text with spaces, newlines or quotes, is replaced, so a caller
 * can't forge log lines through the header.
 */
export function resolveRequestId(header: unknown): string {
  const value: unknown = Array.isArray(header)
    ? (header as unknown[])[0]
    : header;
  if (typeof value === 'string' && SAFE_REQUEST_ID.test(value)) return value;
  return randomUUID();
}
