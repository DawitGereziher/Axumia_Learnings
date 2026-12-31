// lib/auth.ts — browser session for the AXumia web app.
//
// Sign-in state lives in HttpOnly cookies set by the API (`axm_at` / `axm_rt`, `__Host-` / `__Secure-`
// prefixed in production), so page scripts never see a token and an XSS bug cannot steal one.
// What the browser keeps in JavaScript:
//   - the CSRF token, in memory only. The API returns it with every session response and needs it
//     back as `X-CSRF-Token` on any request that changes data;
//   - a "signed in" hint in localStorage, which holds no secret and only saves a round trip.
// Requests that change data and lose their session get one silent refresh, shared by every caller.
//
// Inside an LMS (LTI launch in a cross-site iframe) browsers block the cookies, so that one case uses
// an embedded session instead: the tokens from POST /lti/session are kept in this module's memory only,
// never in storage, and sent as a bearer header. Reloading the frame ends it; the LMS launches again.

export const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

const SESSION_HINT = 'axm_signed_in';
const LEGACY_KEYS = ['access_token', 'token', 'refresh_token'];
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

let csrfToken: string | null = null;

/** Embedded (LTI) session tokens, in memory only. */
let embedded: { accessToken: string; refreshToken: string } | null = null;

/** Parsed JSON from D-auth; fields are read defensively. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped server JSON, narrowed at each use
type Json = Record<string, any>;
let refreshing: Promise<boolean> | null = null;

export interface AuthUser {
  id: string; email: string; name: string; role: string;
  isEmailVerified: boolean; first_name?: string; last_name?: string; image?: string;
}

export interface SessionInfo {
  amr: string[];
  mfaEnabled: boolean;
  mfaVerified: boolean;
}

/** Result of a password or 2-step sign-in. When `mfaRequired` is true, finish with `verifyMfa`. */
export type SignInResult =
  | { mfaRequired: true; mfaToken: string; methods: string[] }
  | { mfaRequired: false; user: AuthUser; recoveryCodesRemaining?: number };

export class AuthApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AuthApiError';
    this.status = status;
    this.code = code;
  }
}

// ── Local state ─────────────────────────────────────────────────────────────

function storage(): Storage | null {
  return typeof window === 'undefined' ? null : window.localStorage;
}

/** Remove tokens that older versions kept in localStorage. */
function dropLegacyTokens() {
  const s = storage();
  if (!s) return;
  for (const key of LEGACY_KEYS) s.removeItem(key);
}

function markSignedIn(token?: string) {
  if (token) csrfToken = token;
  storage()?.setItem(SESSION_HINT, '1');
  dropLegacyTokens();
}

/** Forget the session locally. The cookies are cleared by the API on logout or a failed refresh. */
export function clearSession() {
  csrfToken = null;
  embedded = null;
  storage()?.removeItem(SESSION_HINT);
  dropLegacyTokens();
}

/** True when this browser probably has a session. Use it to skip calls; the API stays the authority. */
export function hasSession(): boolean {
  return embedded !== null || storage()?.getItem(SESSION_HINT) === '1';
}

/** True while this page runs on an embedded LMS session. */
export function isEmbedded(): boolean {
  return embedded !== null;
}

/** Keeps the tokens of a body-delivered session (LTI launch) in memory for this page. */
function startEmbedded(body: Json): boolean {
  if (typeof body.accessToken !== 'string' || typeof body.refreshToken !== 'string') return false;
  embedded = { accessToken: body.accessToken, refreshToken: body.refreshToken };
  return true;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

// ── Response helpers ────────────────────────────────────────────────────────

export function normalizeAuthUser(raw: Record<string, unknown>): AuthUser {
  const first = (raw.first_name as string) || '';
  const last = (raw.last_name as string) || '';
  const name =
    (raw.name as string) ||
    [first, last].filter(Boolean).join(' ').trim() ||
    (raw.email as string) ||
    'User';
  return {
    id: raw.id as string,
    email: raw.email as string,
    name,
    role: (raw.role as string) || 'student',
    isEmailVerified: Boolean(raw.isEmailVerified ?? raw.is_email_verified),
    first_name: first || undefined,
    last_name: last || undefined,
    image: (raw.image as string) || undefined,
  };
}

async function readJson(res: Response): Promise<Json> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new AuthApiError(`Server error (${res.status}). Please try again shortly.`, res.status);
  }
}

function errorFrom(res: Response, body: Json, fallback: string): AuthApiError {
  const message =
    (typeof body.error === 'string' && body.error !== body.code ? body.error : null) ||
    (Array.isArray(body.message) ? body.message[0] : body.message) ||
    fallback;
  return new AuthApiError(message, res.status, body.code);
}

/** Calls a D-auth endpoint (`/auth/...`) with cookie delivery. */
async function authCall(path: string, init: RequestInit & { json?: unknown } = {}): Promise<{ res: Response; body: Json }> {
  const headers = new Headers(init.headers || {});
  const method = (init.method || 'GET').toUpperCase();
  if (embedded) {
    headers.set('Authorization', `Bearer ${embedded.accessToken}`);
  } else {
    headers.set('X-Auth-Delivery', 'cookie');
    if (!SAFE_METHODS.has(method) && csrfToken) headers.set('X-CSRF-Token', csrfToken);
  }
  if (init.json !== undefined) headers.set('Content-Type', 'application/json');
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      ...init,
      method,
      headers,
      credentials: embedded ? 'omit' : 'include',
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  } catch {
    throw new AuthApiError('Unable to reach the server. Please check your connection.', 0);
  }
  return { res, body: await readJson(res) };
}

function sessionResult(body: Json): SignInResult {
  if (body.mfaRequired) {
    return { mfaRequired: true, mfaToken: body.mfaToken, methods: body.methods || ['totp'] };
  }
  if (!startEmbedded(body)) markSignedIn(body.csrfToken);
  return {
    mfaRequired: false,
    user: normalizeAuthUser(body.user || {}),
    recoveryCodesRemaining: body.recoveryCodesRemaining,
  };
}

// ── Session lifecycle ───────────────────────────────────────────────────────

export async function login(email: string, password: string): Promise<SignInResult> {
  const { res, body } = await authCall('/auth/login', { method: 'POST', json: { email, password } });
  if (!res.ok) throw errorFrom(res, body, 'Sign-in failed');
  return sessionResult(body);
}

/** Second step of sign-in: a 6-digit code from the authenticator app, or a recovery code. */
export async function verifyMfa(mfaToken: string, input: { code?: string; recoveryCode?: string }): Promise<SignInResult> {
  const { res, body } = await authCall('/auth/mfa/verify', { method: 'POST', json: { mfaToken, ...input } });
  if (!res.ok) throw errorFrom(res, body, 'That code did not work');
  return sessionResult(body);
}

/** Finishes Google or another provider's sign-in with the one-time code from the redirect. */
export async function exchangeOAuthCode(code: string): Promise<SignInResult> {
  const { res, body } = await authCall('/auth/oauth/exchange', { method: 'POST', json: { code } });
  if (!res.ok) throw errorFrom(res, body, 'Sign-in link is invalid or expired');
  return sessionResult(body);
}

/** Finishes a sign-in through an organisation's own identity provider (phase G). */
export async function exchangeSsoCode(code: string): Promise<SignInResult> {
  const { res, body } = await authCall('/api/sso/exchange', { method: 'POST', json: { code } });
  if (!res.ok) throw errorFrom(res, body, 'This sign-in has expired. Please start again.');
  return sessionResult(body);
}

/** Asks for a reset link. The answer is the same whether or not the account exists. */
export async function requestPasswordReset(email: string): Promise<void> {
  const { res, body } = await authCall('/auth/forgot-password', { method: 'POST', json: { email } });
  if (!res.ok) throw errorFrom(res, body, 'Could not send the reset link');
}

/** Sets a new password with the token from the reset email. */
export async function resetPassword(token: string, password: string): Promise<void> {
  const { res, body } = await authCall('/auth/reset-password', { method: 'POST', json: { token, password } });
  if (!res.ok) throw errorFrom(res, body, 'Could not reset the password');
}

/** Confirms the email address with the 6-digit code from the verification email (S-01). */
export async function verifyEmail(code: string): Promise<void> {
  const { res, body } = await authCall('/auth/verify-email', { method: 'POST', json: { code } });
  if (!res.ok) throw errorFrom(res, body, 'Invalid or expired verification code');
}

/** Emails a new verification code to the signed-in user. */
export async function resendVerificationEmail(): Promise<void> {
  const { res, body } = await authCall('/auth/resend-verification', { method: 'POST' });
  if (!res.ok) throw errorFrom(res, body, 'Could not send a new code');
}

/** Window event fired when an API call answers 403 EMAIL_NOT_VERIFIED (see EmailVerificationPrompt). */
export const EMAIL_NOT_VERIFIED_EVENT = 'axm:email-not-verified';

export async function register(payload: {
  email: string; password: string; first_name: string; last_name: string; role?: string;
  /** YYYY-MM-DD (phase 7) */
  birth_date?: string;
  accept_terms?: boolean;
  marketing_opt_in?: boolean;
}) {
  const { res, body } = await authCall('/auth/register', { method: 'POST', json: payload });
  if (!res.ok) throw errorFrom(res, body, 'Registration failed');
  markSignedIn(body.csrfToken);
  return body;
}

/**
 * Rotates the session cookies. Concurrent callers share one request; the API's short grace period
 * covers other tabs doing the same.
 */
export function refreshSession(): Promise<boolean> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      if (embedded) {
        const { res, body } = await authCall('/auth/refresh', {
          method: 'POST',
          json: { refreshToken: embedded.refreshToken },
        });
        if (res.ok && startEmbedded(body)) return true;
        clearSession();
        return false;
      }
      const { res, body } = await authCall('/auth/refresh', { method: 'POST' });
      if (res.ok) {
        markSignedIn(body.csrfToken);
        return true;
      }
      // Another tab rotated the session a moment ago; its cookies are already ours.
      if (body.code === 'REFRESH_SUPERSEDED') return (await getSession()) !== null;
      clearSession();
      return false;
    } catch {
      return false;
    } finally {
      setTimeout(() => { refreshing = null; }, 0);
    }
  })();
  return refreshing;
}

/** Current user and session details, refreshing once if the access cookie has expired. */
export async function getSession(allowRefresh = true): Promise<{ user: AuthUser; session: SessionInfo } | null> {
  try {
    let { res, body } = await authCall('/auth/me');
    if (res.status === 401 && allowRefresh && (await refreshSession())) {
      ({ res, body } = await authCall('/auth/me'));
    }
    if (!res.ok || !body.user) {
      if (res.status === 401) clearSession();
      return null;
    }
    if (!embedded) markSignedIn(body.csrfToken);
    return {
      user: normalizeAuthUser(body.user),
      session: {
        amr: body.session?.amr ?? [],
        mfaEnabled: Boolean(body.session?.mfaEnabled),
        mfaVerified: Boolean(body.session?.mfaVerified),
      },
    };
  } catch {
    return null;
  }
}

export async function getMe(): Promise<AuthUser | null> {
  return (await getSession())?.user ?? null;
}

export async function logout(): Promise<void> {
  const json = embedded ? { refreshToken: embedded.refreshToken } : undefined;
  await authCall('/auth/logout', { method: 'POST', json }).catch(() => undefined);
  clearSession();
}

/** Signs out every device, this one included. */
export async function logoutEverywhere(): Promise<void> {
  await authFetch('/auth/logout-all', { method: 'POST' }).catch(() => undefined);
  clearSession();
}

// ── LMS launch (LTI 1.3) ────────────────────────────────────────────────────

export type LtiTarget =
  | { kind: 'resource'; courseId: string | null; lessonId: string | null }
  | { kind: 'deep_link'; requestId: string };

/**
 * Exchanges the one-time launch code from the URL fragment for an embedded session. When the
 * account has 2-step sign-in, finish with `verifyMfa`, which keeps the session embedded too.
 */
export async function startLtiSession(
  code: string,
): Promise<{ target: LtiTarget; result: SignInResult }> {
  let res: Response;
  try {
    res = await fetch(`${API}/lti/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify({ code }),
    });
  } catch {
    throw new AuthApiError('Unable to reach the server. Please check your connection.', 0);
  }
  const body = await readJson(res);
  if (!res.ok) throw errorFrom(res, body, 'This launch did not work');
  return { target: body.target as LtiTarget, result: sessionResult(body) };
}

/**
 * Signs in inside the Telegram mini app (phase D) with the launch data Telegram gave the page.
 * Like an LTI launch, the session is kept in memory only; reopening the mini app signs in again.
 */
export async function startTelegramSession(initData: string): Promise<SignInResult> {
  let res: Response;
  try {
    res = await fetch(`${API}/api/telegram/webapp/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify({ init_data: initData }),
    });
  } catch {
    throw new AuthApiError('Unable to reach the server. Please check your connection.', 0);
  }
  const body = await readJson(res);
  if (!res.ok) throw errorFrom(res, body, 'Telegram sign-in did not work');
  return sessionResult(body);
}

// ── Authenticated requests ──────────────────────────────────────────────────

/**
 * fetch() for the API with the session cookies and CSRF header attached. On an expired session it
 * refreshes once and retries; a stale CSRF token is renewed the same way.
 */
export async function authFetch(url: string, options: RequestInit = {}, retry = true): Promise<Response> {
  const headers = new Headers(options.headers || {});
  // Older call sites may still pass a bearer header with no token; it would hide the cookie.
  const authz = headers.get('Authorization');
  if (authz && /^Bearer\s*(null|undefined)?$/i.test(authz.trim())) headers.delete('Authorization');
  const method = (options.method || 'GET').toUpperCase();
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (embedded) headers.set('Authorization', `Bearer ${embedded.accessToken}`);
  else if (!SAFE_METHODS.has(method) && csrfToken) headers.set('X-CSRF-Token', csrfToken);

  const res = await fetch(url.startsWith('http') ? url : `${API}${url}`, {
    ...options,
    method,
    headers,
    credentials: embedded ? 'omit' : 'include',
  });
  const code = res.status === 403
    ? await res.clone().json().then((b) => (typeof b?.code === 'string' ? b.code : undefined), () => undefined)
    : undefined;
  // Routes that need a confirmed email answer 403 EMAIL_NOT_VERIFIED; let the page offer the code step.
  if (code === 'EMAIL_NOT_VERIFIED' && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EMAIL_NOT_VERIFIED_EVENT));
  }
  if (!retry) return res;

  if (res.status === 401 && hasSession()) {
    if (await refreshSession()) return authFetch(url, options, false);
  } else if (code === 'CSRF_FAILED' && !SAFE_METHODS.has(method)) {
    if (await getSession(false)) return authFetch(url, options, false);
  }
  return res;
}
