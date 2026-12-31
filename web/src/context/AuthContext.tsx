'use client';
/**
 * AuthContext.tsx — Production-grade auth context for AXumia Learnings
 *
 * - Loads the user from /auth/me on mount and after sign-in (the session itself is in HttpOnly cookies)
 * - Redirects to /login from protected routes when there is no session
 * - Re-validates every 10 minutes; concurrent refreshes share one request (lib/auth.ts)
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { useRouter, usePathname } from 'next/navigation';
import {
  AuthUser,
  SessionInfo,
  clearSession,
  getSession,
  hasSession,
  logout as endSession,
} from '@/lib/auth';

// ─── Types ──────────────────────────────────────────────────────────────────

interface AuthContextType {
  /** The currently authenticated user, or null if not signed in */
  user: AuthUser | null;
  /** How this session signed in, and whether two-step verification is on and was used */
  session: SessionInfo | null;
  /** True while the initial /auth/me check is in flight */
  isLoading: boolean;
  /** @deprecated use isLoading — kept for backward compat */
  loading: boolean;
  /** True if user is not null */
  isAuthenticated: boolean;
  /** Re-fetch the current user from /auth/me */
  refresh: () => Promise<void>;
  /** Log out the current user and redirect to /login */
  logout: () => Promise<void>;
  /** Update user state after a manual profile update */
  setUser: React.Dispatch<React.SetStateAction<AuthUser | null>>;
}

// ─── Defaults ────────────────────────────────────────────────────────────────

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  isLoading: true,
  loading: true,
  isAuthenticated: false,
  refresh: async () => {},
  logout: async () => {},
  setUser: () => {},
});

// ─── Public routes — do NOT redirect these to /login ─────────────────────────

const PUBLIC_ROUTES = new Set([
  '/',
  '/login',
  '/register',
  '/forgot-password',
  '/courses',
  '/instructors',
  '/leaderboard',
  '/oauth-success',
  '/oauth-video-success',
  // An invitation explains itself before asking the person to sign in (part 33)
  '/organisations/invite',
]);

function isPublicRoute(pathname: string) {
  if (PUBLIC_ROUTES.has(pathname)) return true;
  // LMS (LTI) pages handle a missing session themselves: /login can't open inside the LMS frame.
  if (pathname === '/lti' || pathname.startsWith('/lti/')) return true;
  // Allow /courses/[slug] public detail pages but NOT /courses/[slug]/learn
  if (/^\/courses\/[^/]+$/.test(pathname)) return true;
  if (/^\/instructor\/[^/]+$/.test(pathname)) return true;
  return false;
}

// ─── Provider ────────────────────────────────────────────────────────────────

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser]       = useState<AuthUser | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router   = useRouter();
  const pathname = usePathname();

  // ── Core refresh logic ──────────────────────────────────────────────────────
  // The session lives in HttpOnly cookies; getSession() reads /auth/me and refreshes once if needed.
  // It is asked even without the local hint, since a Google sign-in or another tab may have set cookies.
  const refresh = useCallback(async () => {
    const current = await getSession(true);
    if (!current && hasSession()) clearSession();
    setUser(current?.user ?? null);
    setSession(current?.session ?? null);
  }, []);

  // ── On mount: load user ────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;

    (async () => {
      await refresh();
      if (!cancelled) setIsLoading(false);
    })();

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Protected route guard ──────────────────────────────────────────────────
  useEffect(() => {
    if (isLoading) return;
    if (user) return;
    if (isPublicRoute(pathname)) return;
    // Not logged in on a protected route → redirect
    router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
  }, [isLoading, user, pathname, router]);

  // ── Pro-active token refresh: re-validate every 10 minutes ────────────────
  useEffect(() => {
    const id = setInterval(() => { refresh(); }, 10 * 60 * 1000);
    return () => clearInterval(id);
  }, [refresh]);

  // ── Logout ─────────────────────────────────────────────────────────────────
  const logout = useCallback(async () => {
    await endSession();
    setUser(null);
    setSession(null);
    router.push('/login');
  }, [router]);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        isLoading,
        loading: isLoading,        // backward compat alias
        isAuthenticated: !!user,
        refresh,
        logout,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// ─── Hooks ───────────────────────────────────────────────────────────────────

export const useAuth = () => useContext(AuthContext);

/**
 * useRequireAuth — use in protected page components.
 * Returns { user, isLoading } and automatically redirects
 * to /login if unauthenticated.
 */
export function useRequireAuth() {
  const ctx = useAuth();
  return ctx;
}
