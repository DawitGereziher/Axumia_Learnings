'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useLocale } from 'next-intl';
import { direction, type Locale } from '@/i18n/locales';
import { useAuth } from '@/context/AuthContext';
import { useTranslations } from 'next-intl';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import ThemeToggle from '@/components/ThemeToggle';
import NotificationBell from '@/components/NotificationBell';
import MessagesLink from '@/components/messages/MessagesLink';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';

import { Settings, LogOut, ShieldCheck, Wallet, Search, Heart, Trophy, BookOpen, LifeBuoy, Gavel, Bell, Award, MessageSquare, BarChart3, Building2, Brain, GraduationCap, Library, ClipboardCheck, Users, BadgeCheck, Briefcase } from 'lucide-react';

const getFullUrl = (url?: string | null) => {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) {
    return url;
  }
  const domain = process.env.NEXT_PUBLIC_R2_PUBLIC_DOMAIN || 'https://pub-690cc2b08ff243269c59174e79778c39.r2.dev';
  return `${domain.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;
};

export default function Navbar() {
  const { user, logout } = useAuth();
  const t = useTranslations();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [searchVal, setSearchVal] = useState('');
  const router = useRouter();
  const pathname = usePathname();

  const rtl = direction(useLocale() as Locale) === 'rtl';
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const navLinks = [
    { href: '/courses',       label: t('nav.courses') },
    { href: '/instructors',   label: t('nav.instructors') },
    { href: '/book-session',  label: t('nav.bookSession') },
    { href: '/help-requests', label: t('nav.helpRequests') },
    { href: '/leaderboard',   label: t('nav.leaderboard') },
  ];

  const settingsPath = user?.role === 'instructor' || user?.role === 'admin'
    ? '/settings/instructor'
    : '/settings/student';

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 12);
    window.addEventListener('scroll', fn, { passive: true });
    return () => window.removeEventListener('scroll', fn);
  }, []);

  // Close drawer and account menu on route change or Escape key
  useEffect(() => { setMenuOpen(false); setAccountOpen(false); }, [pathname]);

  useEffect(() => {
    if (!accountOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccountOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [accountOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setAccountOpen((open) => {
          if (open) document.getElementById('user-avatar-btn')?.focus();
          return false;
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const initials = user
    ? `${user.first_name?.[0] ?? ''}${user.last_name?.[0] ?? user.email[0]}`.toUpperCase()
    : '';

  const userAvatar = getFullUrl(user?.image);

  return (
    <>
      <nav aria-label={t('nav.main')} style={{
        position: 'fixed', top: 0, insetInlineStart: 0, insetInlineEnd: 0, zIndex: 100,
        padding: '0 1.5rem',
        background: scrolled ? 'var(--nav-bg-scrolled)' : 'var(--nav-bg)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        borderBottom: scrolled ? '1px solid var(--nav-border)' : '1px solid transparent',
        transition: 'all 0.3s ease',
      }}>
        <div className="container" style={{ display: 'flex', alignItems: 'center', height: '64px', justifyContent: 'space-between' }}>

          {/* Logo */}
          <Link href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <img
              src="/axumia_logo_icon.svg"
              onError={(e) => { e.currentTarget.src = '/axumia_logo_concept_v4.svg'; }}
              alt=""
              style={{ height: '36px', width: 'auto', objectFit: 'contain' }}
            />
            <span style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 800, fontSize: '1.3rem', color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
              AXumia{' '}<span style={{ color: 'var(--accent-text)', fontWeight: 700 }}>Learnings</span>
            </span>
          </Link>

          {/* Center Search Capsule (from Figma KnowledgePulse) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (searchVal.trim()) router.push(`/courses?search=${encodeURIComponent(searchVal.trim())}`);
            }}
            style={{ display: 'flex', alignItems: 'center', flex: '0 1 360px', margin: '0 1.25rem' }}
            className="desktop-search"
            role="search"
          >
            <div style={{
              display: 'flex', alignItems: 'center', width: '100%',
              background: 'var(--card-bg)',
              border: '1px solid var(--card-border)',
              borderRadius: 999, padding: '7px 16px',
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
              transition: 'all 0.2s ease',
            }}>
              <Search size={16} aria-hidden="true" style={{ color: 'var(--accent-text)', marginInlineEnd: 10, flexShrink: 0 }} />
              <input
                type="search"
                aria-label={t('nav.searchLabel')}
                placeholder={t('nav.searchPlaceholder')}
                value={searchVal}
                onChange={(e) => setSearchVal(e.target.value)}
                style={{
                  background: 'none', border: 'none', outline: 'none',
                  color: 'var(--text-primary)', fontSize: '0.86rem', width: '100%',
                  fontWeight: 500,
                }}
              />
            </div>
          </form>

          {/* Desktop nav links */}
          <div style={{ display: 'flex', gap: '1.75rem', alignItems: 'center' }} className="desktop-nav">
            {navLinks.map(({ href, label }) => {
              const isActive = pathname === href;
              return (
                <Link key={href} href={href} aria-current={isActive ? 'page' : undefined} style={{
                  color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                  textDecoration: 'none', fontSize: '0.88rem', fontWeight: isActive ? 700 : 500,
                  transition: 'color 0.15s ease',
                  borderBottom: isActive ? '2px solid var(--accent)' : '2px solid transparent',
                  paddingBottom: '4px',
                }}
                  onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-primary)')}
                  onMouseLeave={e => (e.currentTarget.style.color = isActive ? 'var(--text-primary)' : 'var(--text-secondary)')}>
                  {label}
                </Link>
              );
            })}
          </div>

          {/* Desktop auth area, ThemeToggle & Language Switcher */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }} className="desktop-nav">
            <ThemeToggle />
            <LanguageSwitcher />

            {user ? (
              <>
                <MessagesLink />
                <NotificationBell />
                <Link href="/my-courses" className="btn-ghost" style={{ padding: '0.45rem 1rem', fontSize: '0.85rem', fontWeight: 600, borderRadius: 999 }}>
                  {t('nav.myLearning')}
                </Link>
                <Link href="/dashboard" className="btn-ghost" style={{ padding: '0.45rem 1rem', fontSize: '0.85rem', borderRadius: 999 }}>
                  {t('nav.dashboard')}
                </Link>
                {/* Avatar dropdown */}
                <div ref={accountRef} style={{ position: 'relative' }}>
                  <button
                    id="user-avatar-btn"
                    type="button"
                    title={user.email}
                    // Starts with the initials it shows, so voice control can name it (WCAG 2.5.3)
                    aria-label={userAvatar ? t('nav.accountMenu') : `${initials}, ${t('nav.accountMenu')}`}
                    aria-haspopup="true"
                    aria-expanded={accountOpen}
                    aria-controls="account-menu"
                    onClick={() => setAccountOpen((o) => !o)}
                    style={{
                      width: 38, height: 38, borderRadius: '50%',
                      background: userAvatar ? 'transparent' : 'var(--pine-deep)',
                      border: '2px solid var(--card-border)', color: '#ffffff', cursor: 'pointer',
                      fontWeight: 700, fontSize: '0.85rem',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      overflow: 'hidden',
                      padding: 0,
                      boxShadow: '0 2px 8px rgba(12, 59, 46, 0.15)',
                    }}
                  >
                    {userAvatar ? (
                      <img src={userAvatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      initials
                    )}
                  </button>
                  {/* Dropdown menu */}
                  <div id="account-menu" hidden={!accountOpen} style={{
                    position: 'absolute', top: 'calc(100% + 8px)', insetInlineEnd: 0,
                    background: 'var(--dropdown-bg)', border: '1px solid var(--card-border)',
                    borderRadius: 16, padding: '0.5rem', minWidth: 200,
                    boxShadow: '0 16px 36px rgba(0, 0, 0, 0.25)',
                    display: accountOpen ? 'flex' : 'none', flexDirection: 'column', gap: '0.2rem', zIndex: 200,
                  }}>
                    <div style={{ padding: '0.6rem 0.75rem', borderBottom: '1px solid var(--card-border)', marginBottom: '0.2rem' }}>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{t('nav.signedInAs')}</div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-primary)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.email}</div>
                    </div>
                    <Link id="nav-wishlist-link" href="/wishlist" style={dropdownItemStyle}>
                      <Heart size={15} aria-hidden="true" /> {t('nav.wishlist')}
                    </Link>
                    <Link id="nav-certificates-link" href="/certificates" style={dropdownItemStyle}>
                      <Award size={15} aria-hidden="true" /> {t('nav.certificates')}
                    </Link>
                    <Link id="nav-practice-link" href="/practice" style={dropdownItemStyle}>
                      <Brain size={15} aria-hidden="true" /> {t('nav.practice')}
                    </Link>
                    <Link id="nav-exams-link" href="/exams" style={dropdownItemStyle}>
                      <ClipboardCheck size={15} aria-hidden="true" /> {t('nav.exams')}
                    </Link>
                    <Link id="nav-cohorts-link" href="/cohorts" style={dropdownItemStyle}>
                      <Users size={15} aria-hidden="true" /> {t('nav.cohorts')}
                    </Link>
                    <Link id="nav-badges-link" href="/my-badges" style={dropdownItemStyle}>
                      <BadgeCheck size={15} aria-hidden="true" /> {t('nav.badges')}
                    </Link>
                    <Link id="nav-jobs-link" href="/jobs" style={dropdownItemStyle}>
                      <Briefcase size={15} aria-hidden="true" /> {t('nav.jobs')}
                    </Link>
                    <Link id="nav-my-skills-link" href="/my-skills" style={dropdownItemStyle}>
                      <GraduationCap size={15} aria-hidden="true" /> {t('nav.mySkills')}
                    </Link>
                    <Link id="nav-leaderboard-link" href="/leaderboard" style={dropdownItemStyle}>
                      <Trophy size={15} aria-hidden="true" /> {t('nav.leaderboard')}
                    </Link>
                    <Link id="nav-settings-link" href={settingsPath} style={dropdownItemStyle}>
                      <Settings size={15} aria-hidden="true" /> {t('nav.settings')}
                    </Link>
                    {(user.role === 'instructor' || user.role === 'admin') && (
                      <Link id="nav-instructor-courses-link" href="/instructor/courses" style={dropdownItemStyle}>
                        <BookOpen size={15} aria-hidden="true" /> {t('nav.myTeachingCourses')}
                      </Link>
                    )}
                    {(user.role === 'instructor' || user.role === 'admin') && (
                      <Link id="nav-question-banks-link" href="/instructor/question-banks" style={dropdownItemStyle}>
                        <Library size={15} aria-hidden="true" /> {t('nav.questionBanks')}
                      </Link>
                    )}
                    <Link id="nav-organisations-link" href="/organisations" style={dropdownItemStyle}>
                      <Building2 size={15} aria-hidden="true" /> {t('nav.organisations')}
                    </Link>
                    <Link id="nav-help-mine-link" href="/help-requests/mine" style={dropdownItemStyle}>
                      <LifeBuoy size={15} aria-hidden="true" /> {t('nav.myHelpRequests')}
                    </Link>
                    {(user.role === 'instructor' || user.role === 'admin') && (
                      <Link id="nav-help-bids-link" href="/help-requests/bids" style={dropdownItemStyle}>
                        <Gavel size={15} aria-hidden="true" /> {t('nav.myBids')}
                      </Link>
                    )}
                    {(user.role === 'instructor') && (
                      <Link id="nav-analytics-link" href="/instructor/analytics" style={dropdownItemStyle}>
                        <BarChart3 size={15} aria-hidden="true" /> {t('nav.analytics')}
                      </Link>
                    )}
                    {(user.role === 'instructor') && (
                      <Link id="nav-payouts-link" href="/instructor/payouts" style={{ ...dropdownItemStyle, color: 'var(--accent-text)' }}>
                        <Wallet size={15} aria-hidden="true" /> {t('nav.earnings')}
                      </Link>
                    )}
                    {user.role === 'admin' && (
                      <Link id="nav-admin-link" href="/admin" style={{ ...dropdownItemStyle, color: 'var(--accent-text)' }}>
                        <ShieldCheck size={15} aria-hidden="true" /> {t('nav.admin')}
                      </Link>
                    )}
                    <button id="nav-logout-btn" onClick={logout} style={{ ...dropdownItemStyle, background: 'none', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'start', color: 'var(--error)' }}>
                      <LogOut size={15} aria-hidden="true" /> {t('nav.logout')}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  id="nav-signin-btn"
                  style={{
                    background: 'var(--pine-deep)',
                    color: '#ffffff',
                    padding: '0.5rem 1.4rem',
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    borderRadius: 999,
                    textDecoration: 'none',
                    boxShadow: '0 4px 14px rgba(12, 59, 46, 0.2)',
                    transition: 'all 0.2s ease',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.transform = 'translateY(-1px)';
                    e.currentTarget.style.boxShadow = '0 6px 18px rgba(12, 59, 46, 0.3)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.transform = 'none';
                    e.currentTarget.style.boxShadow = '0 4px 14px rgba(12, 59, 46, 0.2)';
                  }}
                >
                  {t('nav.signIn')}
                </Link>
                <Link
                  href="/register"
                  id="nav-register-btn"
                  style={{
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--card-border)',
                    padding: '0.5rem 1.25rem',
                    fontSize: '0.88rem',
                    fontWeight: 600,
                    borderRadius: 999,
                    textDecoration: 'none',
                    transition: 'all 0.2s ease',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.background = 'var(--card-bg)';
                    e.currentTarget.style.borderColor = 'var(--accent)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.background = 'transparent';
                    e.currentTarget.style.borderColor = 'var(--card-border)';
                  }}
                >
                  {t('nav.getStarted')}
                </Link>
              </>
            )}
          </div>

          {/* Mobile hamburger */}
          <button
            id="mobile-menu-toggle"
            type="button"
            aria-label={menuOpen ? t('a11y.closeMenu') : t('a11y.openMenu')}
            aria-expanded={menuOpen}
            aria-controls="mobile-drawer"
            onClick={() => setMenuOpen(o => !o)}
            style={{
              display: 'none', background: 'none', border: 'none',
              cursor: 'pointer', padding: '0.5rem',
              flexDirection: 'column', gap: '5px',
            }}
            className="mobile-menu-btn"
          >
            {[0, 1, 2].map(i => (
              <span key={i} aria-hidden="true" style={{
                display: 'block', width: 22, height: 2,
                background: 'var(--text-primary)', borderRadius: 2,
                transition: 'all 0.3s',
                transform: menuOpen
                  ? i === 0 ? 'rotate(45deg) translate(5px, 5px)'
                  : i === 2 ? 'rotate(-45deg) translate(5px, -5px)'
                  : 'scaleX(0)'
                  : 'none',
              }} />
            ))}
          </button>
        </div>
      </nav>

      {/* Mobile drawer overlay */}
      {menuOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 98,
            background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)',
          }}
        />
      )}

      {/* Mobile drawer */}
      <div id="mobile-drawer" inert={!menuOpen} aria-hidden={!menuOpen} style={{
        position: 'fixed', top: 64, insetInlineEnd: 0, width: 'min(320px, 85vw)',
        visibility: menuOpen ? 'visible' : 'hidden',
        height: 'calc(100vh - 64px)', zIndex: 99,
        background: 'var(--bg-secondary)',
        borderInlineStart: '1px solid var(--card-border)',
        backdropFilter: 'blur(20px)',
        padding: '2rem 1.5rem',
        display: 'flex', flexDirection: 'column', gap: '0.5rem',
        transform: menuOpen ? 'translateX(0)' : `translateX(${rtl ? '-100%' : '100%'})`,
        transition: 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), visibility 0.3s',
      }}>
        <div style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('nav.appearance')}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ThemeToggle />
            <LanguageSwitcher />
          </div>
        </div>

        {navLinks.map(({ href, label }) => (
          <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined} style={{
            color: pathname === href ? 'var(--text-primary)' : 'var(--text-secondary)', textDecoration: 'none',
            padding: '0.75rem 1rem', borderRadius: 10,
            fontSize: '0.95rem', fontWeight: pathname === href ? 700 : 500,
            background: pathname === href ? 'var(--accent-soft)' : 'transparent',
            transition: 'all 0.15s',
          }}>
            {label}
          </Link>
        ))}

        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {user ? (
            <>
              <div style={{ padding: '0.5rem 1rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                {t.rich('nav.signedInAsEmail', { email: user.email, strong: (chunks) => <strong style={{ color: 'var(--text-primary)' }}>{chunks}</strong> })}
              </div>
              <Link href="/my-courses" className="btn-primary" style={{ textAlign: 'center', padding: '0.65rem' }}>
                {t('nav.myLearning')}
              </Link>
              <Link href="/wishlist" className="btn-ghost" style={{ textAlign: 'center', padding: '0.65rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
                <Heart size={16} aria-hidden="true" /> {t('nav.wishlist')}
              </Link>
              <Link href="/certificates" className="btn-ghost" style={{ textAlign: 'center', padding: '0.65rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
                <Award size={15} aria-hidden="true" /> {t('nav.certificates')}
              </Link>
              <Link href="/messages" className="btn-ghost" style={{ textAlign: 'center', padding: '0.65rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
                <MessageSquare size={15} aria-hidden="true" /> {t('nav.messages')}
              </Link>
              <Link href="/dashboard" className="btn-ghost" style={{ textAlign: 'center', padding: '0.65rem' }}>
                {t('nav.dashboard')}
              </Link>
              {(user.role === 'instructor' || user.role === 'admin') && (
                <Link href="/instructor/courses" className="btn-ghost" style={{ textAlign: 'center', padding: '0.65rem' }}>
                  {t('nav.myTeachingCourses')}
                </Link>
              )}
              <Link href="/help-requests/mine" className="btn-ghost" style={{ textAlign: 'center', padding: '0.65rem' }}>
                {t('nav.myHelpRequests')}
              </Link>
              {(user.role === 'instructor' || user.role === 'admin') && (
                <Link href="/help-requests/bids" className="btn-ghost" style={{ textAlign: 'center', padding: '0.65rem' }}>
                  {t('nav.myBids')}
                </Link>
              )}
              <Link id="mobile-notifications-link" href="/notifications" className="btn-ghost" style={{ textAlign: 'center', padding: '0.65rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
                <Bell size={15} aria-hidden="true" /> {t('nav.notifications')}
              </Link>
              <Link id="mobile-settings-link" href={settingsPath} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 10, padding: '0.65rem 1rem', color: 'var(--text-secondary)', textDecoration: 'none', textAlign: 'center', fontSize: '0.88rem' }}>
                <Settings size={15} aria-hidden="true" /> {t('nav.settings')}
              </Link>
              <button onClick={logout} className="btn-ghost" style={{ padding: '0.65rem', cursor: 'pointer', color: 'var(--error)' }}>
                {t('nav.logout')}
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="btn-ghost" style={{ textAlign: 'center', padding: '0.75rem' }}>
                {t('nav.signIn')}
              </Link>
              <Link href="/register" className="btn-primary" style={{ textAlign: 'center', padding: '0.75rem' }}>
                {t('nav.getStarted')}
              </Link>
            </>
          )}
        </div>
      </div>

      <style>{`
        @media (max-width: 768px) {
          .desktop-nav { display: none !important; }
          .mobile-menu-btn { display: flex !important; }
        }
      `}</style>
    </>
  );
}

const dropdownItemStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: '0.5rem',
  padding: '0.55rem 0.75rem', borderRadius: 8,
  fontSize: '0.85rem', fontWeight: 600,
  color: 'var(--text-secondary)', textDecoration: 'none',
  transition: 'background 0.15s',
};
