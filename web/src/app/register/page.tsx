'use client';

import React, { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { register } from '@/lib/auth';
import { useAuth } from '@/context/AuthContext';
import { useTranslations } from 'next-intl';
import SsoButtons from '@/components/SsoButtons';
import Navbar from '@/components/Navbar';
import Highlight from '@/components/Highlight';
import { GraduationCap, UserCheck, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { Suspense } from 'react';

function RegisterContent() {
  const searchParams = useSearchParams();
  const initialRole = searchParams.get('role') === 'instructor' ? 'instructor' : 'student';

  const [form, setForm] = useState({
    email: '', password: '', first_name: '', last_name: '',
    role: initialRole,
    birth_date: '',
  });
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [showPw, setShowPw]   = useState(false);
  const [error, setError]     = useState('');
  const [loading, setLoading] = useState(false);
  const { refresh } = useAuth();
  const t = useTranslations('auth');
  const router = useRouter();

  // Keep role in sync if URL query parameter changes
  React.useEffect(() => {
    const r = searchParams.get('role');
    if (r === 'instructor' || r === 'student') {
      setForm(f => ({ ...f, role: r }));
    }
  }, [searchParams]);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      const result = await register({ ...form, accept_terms: acceptTerms, marketing_opt_in: marketing });
      await refresh();
      // Learners under the consent age ask a parent or guardian next (phase 7)
      // Then the 6-digit code that sign-up emailed (S-01); the code page continues to the next step.
      const next = result?.privacy?.needs_guardian ? '/account/privacy' : '/dashboard';
      router.push(`/verify-email?sent=1&redirect=${encodeURIComponent(next)}`);
    } catch (err) {
      const e = err as Error & { code?: string };
      setError(e?.code === 'TOO_YOUNG' ? t('tooYoung', { minAge: 13 }) : e?.message || t('genericError'));
    }
    finally { setLoading(false); }
  };

  const isInstructor = form.role === 'instructor';

  return (
    <main style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
      <Navbar />

      <style>{`
        .auth-split-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          min-height: calc(100vh - 64px);
          margin-top: 64px;
          flex: 1;
        }
        @media (max-width: 900px) {
          .auth-split-grid {
            grid-template-columns: 1fr;
          }
          .auth-split-media {
            display: none !important;
          }
        }
      `}</style>

      <div className="auth-split-grid">

        {/* ── Left — full-height info panel ─────────────────────────────── */}
        <div className="auth-split-media" style={{ position: 'relative', overflow: 'hidden', background: 'var(--bg-secondary)' }}>
          <img
            src={isInstructor ? '/assets/hero-instructor.jpg' : '/assets/join-community.jpg'}
            onError={(e) => { e.currentTarget.src = isInstructor ? '/assets/login-instructor-banner.jpg' : '/assets/hero-student.jpg'; }}
            alt=""
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', transition: 'all 0.5s ease' }}
          />
          <div style={{
            position: 'absolute', inset: 0,
            background: 'linear-gradient(to right, rgba(7, 38, 31, 0.95) 0%, rgba(12, 59, 46, 0.72) 100%)',
            display: 'flex', flexDirection: 'column', justifyContent: 'center',
            padding: 'clamp(2rem, 5vw, 4rem)',
          }}>
            <div style={{ marginBottom: '1rem' }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 7,
                background: isInstructor ? 'rgba(253, 224, 71, 0.2)' : 'rgba(253, 224, 71, 0.15)',
                border: '1px solid rgba(253, 224, 71, 0.3)',
                borderRadius: 999, padding: '5px 14px', fontSize: '0.72rem',
                color: 'var(--highlight-text)', fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase',
              }}>
                {isInstructor ? t('educatorEyebrow') : t('studentEyebrow')}
              </span>
            </div>
            <h2 style={{
              fontFamily: 'Outfit, sans-serif', fontWeight: 800,
              fontSize: 'clamp(1.8rem, 3.2vw, 2.6rem)',
              color: 'var(--text-primary)', lineHeight: 1.2, marginBottom: '1rem',
            }}>
              {t.rich(isInstructor ? 'joinInstructorHeadline' : 'joinStudentHeadline', {
                br: () => <br />,
                hl: (chunks) => <Highlight color="var(--highlight-text)">{chunks}</Highlight>,
              })}
            </h2>
            <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: '0.92rem', lineHeight: 1.65, marginBottom: '1.75rem', maxWidth: 380 }}>
              {isInstructor
                ? t('joinInstructorPitch')
                : t('joinStudentPitch')}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {(isInstructor
                ? [t('joinInstructorPoint1'), t('joinInstructorPoint2'), t('joinInstructorPoint3'), t('joinInstructorPoint4')]
                : [t('joinStudentPoint1'), t('joinStudentPoint2', { value: 5000 }), t('joinStudentPoint3'), t('joinStudentPoint4')]
              ).map(item => (
                <div key={item} style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'rgba(255,255,255,0.92)', fontSize: '0.88rem', fontWeight: 600 }}>
                  <CheckCircle2 size={16} color="var(--highlight-text)" aria-hidden="true" style={{ flexShrink: 0 }} />
                  {item}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Right — form panel ───────────────────────────────────────── */}
        <div style={{
          display: 'flex', flexDirection: 'column', justifyContent: 'center',
          padding: 'clamp(2rem, 5vw, 4rem)',
          background: 'var(--bg-primary)',
          overflowY: 'auto',
        }}>
          <div style={{ maxWidth: 440, width: '100%', margin: '0 auto' }}>

            {/* Logo + title */}
            <div style={{ marginBottom: '1.75rem' }}>
              <Link href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 10, marginBottom: '1.5rem' }}>
                <img src="/axumia_logo_icon.svg" onError={(e) => { e.currentTarget.src = '/axumia_logo_concept_v4.svg'; }} alt="" style={{ height: 36 }} />
                <span style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: '1.2rem', color: 'var(--text-primary)' }}>
                  AXumia<span style={{ color: 'var(--accent-text)', fontWeight: 600, marginInlineStart: 3 }}>Learnings</span>
                </span>
              </Link>
              <h1 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: '1.85rem', color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                {isInstructor ? t('joinInstructorTitle') : t('joinStudentTitle')}
              </h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                {isInstructor
                  ? t('joinInstructorBody')
                  : t('joinStudentBody')}
              </p>
            </div>

            {/* Role tabs */}
            <div style={{
              display: 'flex', background: 'var(--bg-secondary)',
              border: '1px solid var(--card-border)', borderRadius: 999,
              padding: 4, gap: 4, marginBottom: '1.5rem',
            }}>
              {(['student', 'instructor'] as const).map(r => (
                <button
                  key={r}
                  type="button"
                  id={`reg-role-${r}`}
                  aria-pressed={form.role === r}
                  onClick={() => {
                    setForm(f => ({ ...f, role: r }));
                    if (typeof window !== 'undefined') {
                      const url = new URL(window.location.href);
                      url.searchParams.set('role', r);
                      window.history.replaceState({}, '', url.toString());
                    }
                  }}
                  style={{
                    flex: 1, padding: '0.65rem 1rem', borderRadius: 999, border: 'none',
                    background: form.role === r ? 'var(--pine-deep)' : 'transparent',
                    color: form.role === r ? '#ffffff' : 'var(--text-secondary)',
                    fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer',
                    transition: 'all 0.2s', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                    boxShadow: form.role === r ? '0 4px 12px rgba(12, 59, 46, 0.2)' : 'none',
                  }}
                >
                  {r === 'student' ? <GraduationCap size={16} aria-hidden="true" /> : <UserCheck size={16} aria-hidden="true" />}
                  {r === 'student' ? t('iAmStudent') : t('iAmInstructor')}
                </button>
              ))}
            </div>

            {/* OAuth */}
            <SsoButtons />

            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', margin: '1.25rem 0' }}>
              <div style={{ flex: 1, height: 1, background: 'var(--card-border)' }} />
              <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                {t('orRegisterEmail')}
              </span>
              <div style={{ flex: 1, height: 1, background: 'var(--card-border)' }} />
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label htmlFor="reg-first" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>{t('firstName')}</label>
                  <input id="reg-first" type="text" required autoComplete="given-name" className="input-field"
                    value={form.first_name} onChange={set('first_name')} />
                </div>
                <div>
                  <label htmlFor="reg-last" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>{t('lastName')}</label>
                  <input id="reg-last" type="text" required autoComplete="family-name" className="input-field"
                    value={form.last_name} onChange={set('last_name')} />
                </div>
              </div>

              <div>
                <label htmlFor="reg-email" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>{t('email')}</label>
                <input id="reg-email" type="email" required autoComplete="email" className="input-field" placeholder={t('emailPlaceholder')}
                  value={form.email} onChange={set('email')} />
              </div>

              <div>
                <label htmlFor="reg-password" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>{t('password')}</label>
                <div style={{ position: 'relative' }}>
                  <input id="reg-password" type={showPw ? 'text' : 'password'} required minLength={8} autoComplete="new-password" className="input-field"
                    aria-describedby="reg-password-hint"
                    value={form.password} onChange={set('password')} style={{ paddingInlineEnd: '3rem' }} />
                  <button type="button" onClick={() => setShowPw(v => !v)} aria-label={showPw ? t('hidePassword') : t('showPassword')} aria-pressed={showPw} style={{
                    position: 'absolute', insetInlineEnd: 6, top: '50%', transform: 'translateY(-50%)',
                    background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0,
                    minWidth: 32, minHeight: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    {showPw ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <p id="reg-password-hint" style={{ color: 'var(--text-muted)', fontSize: '0.78rem', marginTop: -8 }}>{t('passwordHint')}</p>

              <div>
                <label htmlFor="reg-birth" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>{t('birthDate')}</label>
                <input id="reg-birth" type="date" required autoComplete="bday" className="input-field"
                  max={new Date().toISOString().slice(0, 10)} aria-describedby="reg-birth-hint"
                  value={form.birth_date} onChange={set('birth_date')} />
                <p id="reg-birth-hint" style={{ color: 'var(--text-muted)', fontSize: '0.78rem', marginTop: 6 }}>{t('birthDateHint', { consentAge: 16 })}</p>
              </div>

              <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: '0.85rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                <input id="reg-terms" type="checkbox" required checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)}
                  style={{ marginTop: 3, minWidth: 20, minHeight: 20 }} />
                <span>
                  {t.rich('acceptTerms', {
                    terms: (chunks) => <Link href="/terms" target="_blank" style={{ color: 'var(--accent-text)', textDecoration: 'underline' }}>{chunks}</Link>,
                    privacy: (chunks) => <Link href="/privacy" target="_blank" style={{ color: 'var(--accent-text)', textDecoration: 'underline' }}>{chunks}</Link>,
                  })}
                </span>
              </label>

              <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                <input id="reg-marketing" type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)}
                  style={{ marginTop: 3, minWidth: 20, minHeight: 20 }} />
                <span>{t('marketingOptIn')}</span>
              </label>
              {error && (
                <div role="alert" style={{
                  background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
                  borderRadius: 6, padding: '0.7rem 1rem', color: 'var(--error)', fontSize: '0.85rem',
                }}>
                  {error}
                </div>
              )}

              <button id="reg-submit" type="submit" className="btn-primary"
                disabled={loading} style={{
                  width: '100%', padding: '0.85rem', marginTop: '0.25rem',
                  opacity: loading ? 0.7 : 1, fontSize: '0.95rem', borderRadius: 999,
                  background: 'var(--pine-deep)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                }}>
                {isInstructor ? <UserCheck size={18} aria-hidden="true" /> : <GraduationCap size={18} aria-hidden="true" />}
                {loading ? t('creatingAccount') : isInstructor ? t('createInstructorAccount') : t('createStudentAccount')}
              </button>
            </form>

            <p style={{ textAlign: 'center', marginTop: '1.5rem', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
              {t('haveAccount')}{' '}
              <Link href={`/login?role=${form.role}`} style={{ color: 'var(--accent-text)', fontWeight: 700, textDecoration: 'none' }}>
                {t('signIn')}
              </Link>
            </p>

          </div>
        </div>
      </div>
    </main>
  );
}

function LoadingText() {
  return <>{useTranslations('a11y')('loading')}</>;
}

export default function RegisterPage() {
  return (
    <Suspense fallback={
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)', color: 'var(--text-muted)' }}>
        <LoadingText />
      </div>
    }>
      <RegisterContent />
    </Suspense>
  );
}
