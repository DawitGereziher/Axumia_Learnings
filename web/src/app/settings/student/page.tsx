'use client';

import React, { useEffect, useState } from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import RegionSettings from '@/components/settings/RegionSettings';
import AvatarUploader from '@/components/settings/AvatarUploader';
import SecurityPanel from '@/components/settings/SecurityPanel';
import PrivacyPanel from '@/components/settings/PrivacyPanel';
import Link from 'next/link';
import {
  User,
  Lock,
  GraduationCap,
  Save,
  Loader2,
  CheckCircle2,
  BookOpen,
  Sparkles,
  CreditCard,
  Heart,
  ArrowRight,
  Languages,
  ShieldCheck, Smartphone } from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

type Tab = 'account' | 'region' | 'security' | 'billing' | 'privacy';


export default function StudentSettingsPage() {
  const tr = useTranslations('pages.settingsStudent');
  const { user, loading } = useAuth();
  const t = useTranslations();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('account');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'account',  label: t('settings.tabAccount'),  icon: <User size={16} /> },
    { id: 'billing',  label: t('settings.tabBilling'),                         icon: <CreditCard size={16} /> },
    { id: 'region',    label: t('settings.tabRegion'),   icon: <Languages size={16} /> },
    { id: 'security', label: t('settings.tabSecurity'),     icon: <Lock size={16} /> },
    { id: 'privacy',  label: t('settings.tabPrivacy'),  icon: <ShieldCheck size={16} /> },
  ];

  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
  });
  const [avatar, setAvatar] = useState<string | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);


  useEffect(() => {
    if (!loading && !user) router.push('/login');
  }, [user, loading, router]);

  useEffect(() => {
    if (!user) return;
    authFetch(`${API}/api/users/me`)
      .then(r => r.ok && r.json())
      .then(d => {
        if (!d) return;
        setForm({
          first_name: d.first_name || '',
          last_name:  d.last_name  || '',
        });
        setAvatar(d.image || null);
        setEmailVerified(d.is_email_verified ?? false);
      })
      .catch(() => {});
  }, [user]);

  const showMessage = (type: 'success' | 'error', text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 4000);
  };

  const saveAccount = async () => {
    setSaving(true);
    try {
      // Phone is kept on the instructor profile only; users have no phone column (S-04).
      const res = await authFetch(`${API}/api/users/me`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          first_name: form.first_name.trim(),
          last_name:  form.last_name.trim(),
          image:      avatar   ?? undefined,
        }),
      });
      if (!res.ok) {
        showMessage('error', await responseError(res, tr('failedToSaveChanges')));
        return;
      }
      showMessage('success', tr('profileAndAccountDetails'));
    } catch {
      showMessage('error', tr('failedToSaveChanges'));
    } finally {
      setSaving(false);
    }
  };


  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '0.75rem 1rem',
    background: 'var(--bg-secondary)',
    border: '1px solid var(--card-border)',
    borderRadius: 12,
    color: 'var(--text-primary)',
    fontSize: '0.9rem',
    outline: 'none',
    boxSizing: 'border-box',
    transition: 'border-color 0.15s',
  };

  if (loading || !user) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)' }}>
        <div style={{ width: 36, height: 36, borderRadius: '50%', border: '3px solid var(--pine-deep)', borderTopColor: 'transparent', animation: 'spin 0.8s linear infinite' }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </main>
    );
  }

  return (
    <main style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: 'var(--bg-primary)' }}>
      <Navbar />

      {/* ── Full Width Desktop Workspace Container ─────────────────── */}
      <div style={{ paddingTop: '80px', flex: 1 }}>
        <div style={{
          width: '100%',
          maxWidth: '100%',
          padding: '1.5rem clamp(1.5rem, 3.5vw, 4rem) 5rem',
          boxSizing: 'border-box',
        }}>

          {/* ── Hero Banner Container ───────────────────────────────── */}
          <div style={{
            background: 'var(--pine-deep)',
            borderRadius: 24,
            padding: '1.75rem clamp(1.5rem, 3vw, 2.5rem)',
            color: '#ffffff',
            position: 'relative',
            overflow: 'hidden',
            boxShadow: '0 16px 40px rgba(12, 59, 46, 0.2)',
            marginBottom: '2rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1.25rem',
          }}>
            <div style={{ position: 'absolute', top: -50, insetInlineEnd: -40, width: 220, height: 220, borderRadius: '50%', background: 'rgba(253, 224, 71, 0.08)', pointerEvents: 'none' }} />
            <div style={{ position: 'relative', zIndex: 2 }}>
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                background: 'var(--overlay-2)', border: '1px solid rgba(255, 255, 255, 0.2)',
                borderRadius: 999, padding: '0.25rem 0.8rem', fontSize: '0.72rem',
                fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase',
                color: '#fde047', marginBottom: '0.5rem',
              }}>
                <Sparkles size={13} /> S T U D E N T  A C C O U N T
              </div>
              <h1 style={{
                fontFamily: 'Outfit, sans-serif', fontWeight: 800,
                fontSize: 'clamp(1.6rem, 3vw, 2.2rem)', lineHeight: 1.15,
                color: '#ffffff', margin: '0 0 0.35rem', letterSpacing: '-0.02em',
              }}>
                {tr('studentAccount')}{' '}
                <span style={{ position: 'relative', display: 'inline-block', color: '#fde047' }}>
                  {tr('preferences')}
                  <svg style={{ position: 'absolute', bottom: -6, insetInlineStart: 0, width: '100%', height: 10 }} viewBox="0 0 100 20" preserveAspectRatio="none">
                    <path d="M0 15 Q50 0 100 15" stroke="#fde047" strokeWidth="3.5" fill="none" strokeLinecap="round" />
                  </svg>
                </span>
              </h1>
              <p style={{ color: 'rgba(255, 255, 255, 0.85)', fontSize: '0.88rem', margin: 0 }}>
                {user.email} · <span style={{ color: '#fde047', fontWeight: 700 }}>{tr('activeStudentLearner')}</span>
              </p>
            </div>

            {/* Quick Navigation Strip */}
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <Link
                href="/my-courses"
                style={{
                  background: 'var(--overlay-2)', color: '#ffffff',
                  borderRadius: 999, padding: '0.45rem 1.1rem', fontSize: '0.82rem',
                  fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6,
                }}
              >
                <BookOpen size={14} />{' '}{tr('myLearning')}
              </Link>
              <Link
                href="/wishlist"
                style={{
                  background: 'var(--overlay-2)', color: '#fde047',
                  borderRadius: 999, padding: '0.45rem 1.1rem', fontSize: '0.82rem',
                  fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6,
                }}
              >
                <Heart size={14} fill="#fde047" />{' '}{tr('savedWishlist')}
              </Link>
              <Link
                href="/settings/data-and-reminders"
                style={{
                  background: 'var(--overlay-2)', color: '#ffffff',
                  borderRadius: 999, padding: '0.45rem 1.1rem', fontSize: '0.82rem',
                  fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6,
                }}
              >
                <Smartphone size={14} />{' '}{tr('dataAndReminders')}
              </Link>
            </div>
          </div>

          {/* ── Two-Column Desktop Layout ────────────────────────────── */}
          <div className="settings-split-layout" style={{
            display: 'grid',
            gridTemplateColumns: 'clamp(230px, 18vw, 270px) minmax(0, 1fr)',
            gap: '2rem',
            alignItems: 'start',
          }}>
            {/* Sidebar Rail */}
            <nav className="settings-sidebar-nav" style={{
              display: 'flex', flexDirection: 'column', gap: '0.45rem',
              position: 'sticky', top: '88px',
              background: 'var(--card-bg)', border: '1px solid var(--card-border)',
              borderRadius: 20, padding: '0.75rem',
              boxShadow: '0 4px 20px rgba(0,0,0,0.02)',
            }}>
              {TABS.map(t => {
                const isActive = tab === t.id;
                return (
                  <button
                    key={t.id}
                    id={`student-tab-${t.id}`}
                    onClick={() => setTab(t.id)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '0.65rem',
                      padding: '0.75rem 1rem', borderRadius: 12, border: '1px solid',
                      background: isActive ? 'var(--pine-deep)' : 'transparent',
                      borderColor: isActive ? 'var(--pine-deep)' : 'transparent',
                      color: isActive ? '#ffffff' : 'var(--text-secondary)',
                      fontWeight: isActive ? 700 : 500,
                      fontSize: '0.88rem', cursor: 'pointer',
                      textAlign: 'start', transition: 'all 0.15s',
                    }}
                  >
                    <span>{t.icon}</span>
                    <span>{t.label}</span>
                  </button>
                );
              })}

              {/* Become Instructor CTA */}
              {user.role === 'student' && (
                <div style={{ marginTop: '1.25rem', borderTop: '1px solid var(--card-border)', paddingTop: '1rem' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', lineHeight: 1.4 }}>
                    {tr('readyToShareYour')}
                  </div>
                  <Link
                    href="/register?role=instructor"
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                      background: 'rgba(16,185,129,0.12)', color: 'var(--success)',
                      border: '1px solid rgba(16,185,129,0.3)', borderRadius: 12,
                      padding: '0.6rem 0.9rem', fontSize: '0.8rem', fontWeight: 800, textDecoration: 'none',
                    }}
                  >
                    <GraduationCap size={15} />{' '}{tr('applyAsInstructor')}
                  </Link>
                </div>
              )}
            </nav>

            {/* Main Content Workspace */}
            <div style={{
              background: 'var(--card-bg)', border: '1px solid var(--card-border)',
              borderRadius: 24, padding: 'clamp(1.5rem, 2.5vw, 2.5rem)', minHeight: 500,
              boxShadow: '0 4px 20px rgba(0,0,0,0.03)',
            }}>
              {message && (
                <div role={message.type === 'error' ? 'alert' : 'status'} style={{
                  background: message.type === 'success' ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
                  border: `1px solid ${message.type === 'success' ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}`,
                  color: message.type === 'success' ? '#34d399' : '#fca5a5',
                  borderRadius: 12, padding: '0.75rem 1.25rem', fontSize: '0.88rem', marginBottom: '1.75rem',
                  display: 'flex', alignItems: 'center', gap: '0.5rem',
                }}>
                  {message.type === 'success' ? <CheckCircle2 size={16} /> : null}
                  <span>{message.text}</span>
                </div>
              )}

              {/* ════════════════════════════════════════════════════════════
                  TAB 1: Account & Profile Details
                 ════════════════════════════════════════════════════════════ */}
              {tab === 'account' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
                  <div>
                    <h2 style={{ fontWeight: 800, fontSize: '1.2rem', margin: '0 0 0.35rem', color: 'var(--text-primary)' }}>
                      {tr('personalIdentityProfilePhoto')}
                    </h2>
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: 0 }}>
                      {tr('manageYourProfileDisplay')}
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: '2rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <AvatarUploader
                      label={tr('studentAvatarPhoto')}
                      currentUrl={avatar}
                      aspectRatio="1:1"
                      shape="circle"
                      onUpload={(key, url) => setAvatar(url || key)}
                    />

                    <div style={{ flex: 1, minWidth: 280, display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                        <div>
                          <label htmlFor="settings-student-form-first-name" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>{tr('firstName')}</label>
                          <input id="settings-student-form-first-name"
                            type="text"
                            style={inputStyle}
                            value={form.first_name}
                            onChange={e => setForm(p => ({ ...p, first_name: e.target.value }))}
                            placeholder={tr('firstName2')}
                          />
                        </div>
                        <div>
                          <label htmlFor="settings-student-form-last-name" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>{tr('lastName')}</label>
                          <input id="settings-student-form-last-name"
                            type="text"
                            style={inputStyle}
                            value={form.last_name}
                            onChange={e => setForm(p => ({ ...p, last_name: e.target.value }))}
                            placeholder={tr('lastName2')}
                          />
                        </div>
                      </div>

                      {/* Email row with verification status */}
                      <div>
                        <label htmlFor="settings-student-user-email" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                          {tr('primaryLoginEmail')}
                        </label>
                        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                          <input id="settings-student-user-email"
                            type="email"
                            readOnly
                            style={{ ...inputStyle, opacity: 0.65, cursor: 'not-allowed' }}
                            value={user.email}
                          />
                          {emailVerified ? (
                            <span style={{
                              background: 'rgba(16,185,129,0.15)', color: 'var(--success)',
                              border: '1px solid rgba(16,185,129,0.3)', borderRadius: 999,
                              padding: '0.35rem 0.85rem', fontSize: '0.75rem', fontWeight: 800,
                              whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 4,
                            }}>
                              <CheckCircle2 size={13} />{' '}{tr('verified')}
                            </span>
                          ) : (
                            <Link
                              href="/verify-email?redirect=/settings/student"
                              style={{
                                background: 'rgba(245,158,11,0.12)', color: 'var(--warning)',
                                border: '1px solid rgba(245,158,11,0.3)', borderRadius: 10,
                                padding: '0.55rem 1rem', fontSize: '0.8rem', fontWeight: 700,
                                whiteSpace: 'nowrap', textDecoration: 'none',
                              }}
                            >
                              {tr('enterVerificationCode')}
                            </Link>
                          )}
                        </div>
                      </div>

                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={saveAccount}
                      disabled={saving}
                      style={{
                        background: 'var(--pine-deep)', color: '#ffffff',
                        border: 'none', borderRadius: 999,
                        padding: '0.8rem 2rem', fontWeight: 700, fontSize: '0.9rem',
                        cursor: saving ? 'not-allowed' : 'pointer',
                        display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                        boxShadow: '0 4px 14px rgba(12, 59, 46, 0.25)',
                      }}
                    >
                      {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                      {saving ? tr('saving') : tr('saveAccountSettings')}
                    </button>
                  </div>
                </div>
              )}


              {/* ════════════════════════════════════════════════════════════
                  TAB 3: Orders, Purchases & Receipts
                 ════════════════════════════════════════════════════════════ */}
              {tab === 'billing' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
                  <div>
                    <h2 style={{ fontWeight: 800, fontSize: '1.2rem', margin: '0 0 0.35rem', color: 'var(--text-primary)' }}>
                      {tr('purchasedCoursesReceipts')}
                    </h2>
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: 0 }}>
                      {tr('accessYourTransactionReceipts')}
                    </p>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.25rem' }}>
                    <div style={{
                      background: 'var(--bg-secondary)', border: '1px solid var(--card-border)',
                      borderRadius: 18, padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--success)', fontWeight: 800 }}>
                        <CreditCard size={18} />{' '}{tr('activeEnrollments')}
                      </div>
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0 }}>
                        {tr('quicklyJumpIntoYour')}
                      </p>
                      <Link
                        href="/my-courses"
                        style={{
                          marginTop: 'auto', alignSelf: 'flex-start',
                          background: 'var(--pine-deep)', color: '#fff',
                          borderRadius: 10, padding: '0.55rem 1.1rem',
                          fontSize: '0.82rem', fontWeight: 700, textDecoration: 'none',
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                        }}
                      >
                        {tr('openMyLearning')}{' '}<ArrowRight className="flip-rtl" size={13} />
                      </Link>
                    </div>

                    <div style={{
                      background: 'var(--bg-secondary)', border: '1px solid var(--card-border)',
                      borderRadius: 18, padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--highlight-text)', fontWeight: 800 }}>
                        <Heart size={18} fill="#fde047" />{' '}{tr('courseWishlist')}
                      </div>
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0 }}>
                        {tr('reviewCoursesYouSaved')}
                      </p>
                      <Link
                        href="/wishlist"
                        style={{
                          marginTop: 'auto', alignSelf: 'flex-start',
                          background: 'var(--overlay-2)', color: 'var(--text-primary)',
                          border: '1px solid var(--card-border)',
                          borderRadius: 10, padding: '0.55rem 1.1rem',
                          fontSize: '0.82rem', fontWeight: 700, textDecoration: 'none',
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                        }}
                      >
                        {tr('viewSavedCourses')}{' '}<ArrowRight className="flip-rtl" size={13} />
                      </Link>
                    </div>
                  </div>
                </div>
              )}

              {/* ════════════════════════════════════════════════════════════
                  TAB 4: Security & 2FA
                 ════════════════════════════════════════════════════════════ */}
              {tab === 'region' && <RegionSettings />}
              {tab === 'security' && <SecurityPanel />}
              {tab === 'privacy' && <PrivacyPanel />}
            </div>
          </div>
        </div>
      </div>

      <Footer />
      <style>{`
        @media (max-width: 960px) {
          .settings-split-layout {
            grid-template-columns: 1fr !important;
          }
          .settings-sidebar-nav {
            position: static !important;
            display: flex !important;
            flex-direction: row !important;
            overflow-x: auto !important;
            white-space: nowrap !important;
            padding: 0.5rem !important;
            margin-bottom: 1rem !important;
          }
        }
      `}</style>
    </main>
  );
}
