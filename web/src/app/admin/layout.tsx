'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  AlertTriangle, BarChart3, BookOpen, Calendar, CheckCircle2, DollarSign, Flag, History,
  Settings, ShieldCheck, Users, Wallet, MessageSquare, Building2, Network, Bot, ClipboardCheck, FlaskConical } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { AdminContext, api, mayUse, type AdminRouteArea as Area, type PlatformStats } from '@/components/admin/shared';

interface NavItem {
  href: string;
  labelKey: string;
  icon: React.ReactNode;
  area: Area;
  badge?: (s: PlatformStats | null) => number | undefined;
}

const NAV: NavItem[] = [
  { href: '/admin', labelKey: 'navOverview', icon: <BarChart3 size={15} />, area: 'any' },
  { href: '/admin/kyc', labelKey: 'navKyc', icon: <ShieldCheck size={15} />, area: 'kyc', badge: (s) => s?.finance.pendingKycApprovals },
  { href: '/admin/payouts', labelKey: 'navPayouts', icon: <Wallet size={15} />, area: 'finance', badge: (s) => s?.finance.pendingPayouts },
  { href: '/admin/users', labelKey: 'navUsers', icon: <Users size={15} />, area: 'support' },
  { href: '/admin/courses', labelKey: 'navCourses', icon: <BookOpen size={15} />, area: 'content' },
  { href: '/admin/ledger', labelKey: 'navLedger', icon: <DollarSign size={15} />, area: 'finance' },
  { href: '/admin/categories', labelKey: 'navCategories', icon: <Settings size={15} />, area: 'content' },
  { href: '/admin/skills', labelKey: 'navSkills', icon: <Network size={15} />, area: 'content' },
  { href: '/admin/exams', labelKey: 'navExams', icon: <ClipboardCheck size={15} />, area: 'content' },
  { href: '/admin/ai', labelKey: 'navAi', icon: <Bot size={15} />, area: 'content' },
  { href: '/admin/refunds', labelKey: 'tabRefunds', icon: <DollarSign size={15} />, area: 'finance' },
  { href: '/admin/reports', labelKey: 'tabReviewReports', icon: <AlertTriangle size={15} />, area: 'support' },
  { href: '/admin/message-reports', labelKey: 'navMessageReports', icon: <MessageSquare size={15} />, area: 'support' },
  { href: '/admin/organisations', labelKey: 'navOrganisations', icon: <Building2 size={15} />, area: 'support' },
  { href: '/admin/bookings', labelKey: 'tabBookings', icon: <Calendar size={15} />, area: 'support' },
  { href: '/admin/disputes', labelKey: 'tabHelpDisputes', icon: <ShieldCheck size={15} />, area: 'support' },
  { href: '/admin/sessions', labelKey: 'navSessions', icon: <Flag size={15} />, area: 'support' },
  { href: '/admin/insights', labelKey: 'navInsights', icon: <FlaskConical size={15} />, area: 'full' },
  { href: '/admin/audit', labelKey: 'navAudit', icon: <History size={15} />, area: 'full' },
];

/** Strips a language prefix (/am/admin/kyc → /admin/kyc) so the active link is found. */
function basePath(pathname: string): string {
  const m = /^\/[a-z]{2,3}(?=\/admin(\/|$))/.exec(pathname);
  return m ? pathname.slice(m[0].length) : pathname;
}

/**
 * The admin console's frame (checklist part 9): one page per area, a navigation that shows only
 * the areas this admin may use, and shared toasts. Each area loads its own data.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const tr = useTranslations('pages.admin');
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = basePath(usePathname() || '/admin');
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [areas, setAreas] = useState<string[] | null>(null);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

  const showToast = useCallback((msg: string, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 3500);
  }, []);

  const refreshCounts = useCallback(() => {
    api.get('/stats').then(setStats).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!isLoading && !user) router.push('/login?redirect=%2Fadmin');
    if (!isLoading && user && user.role !== 'admin') router.push('/dashboard');
  }, [user, isLoading, router]);

  useEffect(() => {
    if (user?.role !== 'admin') return;
    refreshCounts();
    api.get('/me')
      .then((me: { areas?: string[] }) => setAreas(me.areas ?? []))
      .catch(() => setAreas([]));
  }, [user, refreshCounts]);

  if (isLoading || !user || user.role !== 'admin' || areas === null) return null;

  const items = NAV.filter((n) => mayUse(areas, n.area));
  const current = NAV.filter((n) => n.href === '/admin' ? pathname === '/admin' : pathname.startsWith(n.href)).pop();
  const allowed = !current || mayUse(areas, current.area);

  return (
    <AdminContext.Provider value={{ showToast, refreshCounts, scopes: areas }}>
      <main style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
        <Navbar />

        <div role="status" aria-live="polite">
          {toast && (
            <div style={{
              position: 'fixed', bottom: '1.5rem', insetInlineEnd: '1.5rem', zIndex: 600,
              background: toast.ok ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)',
              border: `1px solid ${toast.ok ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.4)'}`,
              borderRadius: 12, padding: '0.85rem 1.25rem', color: toast.ok ? 'var(--success)' : 'var(--error)',
              fontWeight: 600, fontSize: '0.9rem', backdropFilter: 'blur(12px)',
              display: 'flex', alignItems: 'center', gap: '0.5rem',
            }}>
              {toast.ok ? <CheckCircle2 size={16} aria-hidden="true" /> : <AlertTriangle size={16} aria-hidden="true" />}
              {toast.msg}
            </div>
          )}
        </div>

        <div style={{ paddingTop: '80px', flex: 1 }}>
          <div style={{ background: 'linear-gradient(180deg, rgba(212,175,55,0.06) 0%, transparent 100%)' }}>
            <div className="container" style={{ padding: '2rem 1.5rem 0' }}>
              <div style={{ marginBottom: '1.5rem' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'rgba(212,175,55,0.1)', border: '1px solid rgba(212,175,55,0.25)', borderRadius: 999, padding: '0.3rem 0.85rem', fontSize: '0.78rem', color: 'var(--gold)', fontWeight: 600, marginBottom: '0.75rem' }}>
                  <ShieldCheck size={14} aria-hidden="true" />{' '}{tr('platformOperations')}
                </div>
                <h1 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: '2.2rem', marginBottom: '0.3rem' }}>
                  {tr('consoleTitle')}{' '}<span style={{ color: 'var(--gold)' }}>{tr('console')}</span>
                </h1>
                {areas.length > 0 && (
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: 0 }}>
                    {tr('limitedAreas', { areas: areas.map((a) => tr(`area.${a}`)).join(', ') })}
                  </p>
                )}
              </div>

              <nav aria-label={tr('consoleNav')} style={{ display: 'flex', gap: '0.35rem', borderBottom: '1px solid var(--card-border)', overflowX: 'auto' }}>
                {items.map((n) => {
                  const active = current?.href === n.href;
                  const badge = n.badge?.(stats);
                  return (
                    <Link
                      key={n.href}
                      href={n.href}
                      aria-current={active ? 'page' : undefined}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '0.45rem',
                        padding: '0.75rem 1.1rem', textDecoration: 'none',
                        color: active ? 'var(--gold)' : 'var(--text-secondary)',
                        fontWeight: active ? 700 : 500, fontSize: '0.88rem',
                        borderBottom: `2px solid ${active ? 'var(--gold)' : 'transparent'}`,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <span aria-hidden="true" style={{ display: 'inline-flex' }}>{n.icon}</span> {tr(n.labelKey)}
                      {!!badge && badge > 0 && (
                        <span style={{ background: '#ef4444', color: '#fff', borderRadius: 999, fontSize: '0.65rem', fontWeight: 800, padding: '0.1rem 0.45rem' }}>
                          {badge}
                          <span className="sr-only"> {tr('waiting')}</span>
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>
          </div>

          <div className="container" style={{ padding: '2rem 1.5rem 5rem' }}>
            {allowed ? children : (
              <p role="alert" style={{ color: 'var(--error)' }}>{tr('areaNotAllowed')}</p>
            )}
          </div>
        </div>

        <Footer />
      </main>
    </AdminContext.Provider>
  );
}
