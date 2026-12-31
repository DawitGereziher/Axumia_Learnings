'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { login, logout, verifyMfa, type AuthUser, type SignInResult } from '@/lib/auth';
import { useAuth } from '@/context/AuthContext';
import { useTranslations } from 'next-intl';
import SsoButtons from '@/components/SsoButtons';
import Navbar from '@/components/Navbar';
import Highlight from '@/components/Highlight';
import { GraduationCap, UserCheck, Eye, EyeOff, CheckCircle2 } from 'lucide-react';

function LoginContent() {
  const searchParams = useSearchParams();
  const initialRole = searchParams.get('role') === 'instructor' ? 'instructor' : 'student';

  const [role, setRole]         = useState<'student' | 'instructor'>(initialRole);
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw]     = useState(false);
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);
  // Second step, when the account has two-step verification on
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode]   = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [notice, setNotice]     = useState('');
  const [roleMismatch, setRoleMismatch] = useState(false);
  const { refresh } = useAuth();
  const t = useTranslations('auth');
  const router = useRouter();

  const handleRoleChange = (newRole: 'student' | 'instructor') => {
    setRole(newRole);
    setError('');
    setRoleMismatch(false);
    // Optionally keep query param in URL without full reload
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('role', newRole);
      window.history.replaceState({}, '', url.toString());
    }
  };

  // A Google sign-in for an account with two-step verification continues here (see /oauth-success).
  useEffect(() => {
    if (searchParams.get('mfa') !== '1') return;
    const pending = sessionStorage.getItem('axm_mfa_challenge');
    sessionStorage.removeItem('axm_mfa_challenge');
    if (!pending) return;
    // Deferred so the state change happens after this effect, not during it.
    queueMicrotask(() => {
      setMfaToken(pending);
      setNotice(t('mfaNotice'));
    });
  }, [searchParams]);

  // A failed Google (or other provider) sign-in comes back as /login?error=<reason> (S-05).
  useEffect(() => {
    const reason = searchParams.get('error');
    if (!reason) return;
    const key =
      reason === 'oauth_no_email' ? 'oauthNoEmail'
      : reason === 'oauth_email_unverified' ? 'oauthEmailUnverified'
      : reason === 'account_disabled' ? 'oauthAccountDisabled'
      : reason === 'sso_failed' ? 'ssoFailed'
      : 'oauthFailed';
    queueMicrotask(() => setError(t(key)));
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Only same-site paths are followed after sign-in, so a crafted link cannot send people elsewhere. */
  const safeRedirect = () => {
    const target = searchParams.get('redirect');
    return target && target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/\\') ? target : null;
  };

  const finishSignIn = async (user: AuthUser, recoveryCodesRemaining?: number) => {
    // Strict role gating: the role picked on this page must match the account.
    if (role === 'student' && user.role === 'instructor') {
      await logout();
      setMfaToken(null);
      setError(t('isInstructorAccount'));
      setRoleMismatch(true);
      return;
    }
    if (role === 'instructor' && user.role !== 'instructor' && user.role !== 'admin') {
      await logout();
      setMfaToken(null);
      setError(t('isStudentAccount'));
      setRoleMismatch(true);
      return;
    }
    if (typeof recoveryCodesRemaining === 'number' && recoveryCodesRemaining <= 3) {
      window.alert(t('recoveryCodesLow', { count: recoveryCodesRemaining }));
    }
    await refresh();
    const fallback = user.role === 'instructor' ? '/instructor/courses' : user.role === 'admin' ? '/admin' : '/dashboard';
    router.push(safeRedirect() ?? fallback);
  };

  const handleResult = async (result: SignInResult) => {
    if (result.mfaRequired) {
      setMfaToken(result.mfaToken);
      setMfaCode('');
      setNotice(t('mfaNotice'));
      return;
    }
    await finishSignIn(result.user, result.recoveryCodesRemaining);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setRoleMismatch(false);
    setLoading(true);
    try {
      if (mfaToken) {
        const code = mfaCode.trim();
        await handleResult(await verifyMfa(mfaToken, useRecovery ? { recoveryCode: code } : { code: code.replace(/\s+/g, '') }));
      } else {
        await handleResult(await login(email, password));
      }
    } catch (caught) {
      const err = caught as { code?: string; message?: string };
      if (err?.code === 'MFA_CHALLENGE_INVALID') {
        setMfaToken(null);
        setNotice('');
      }
      setError(err?.message || t('signInFailed'));
    } finally {
      setLoading(false);
    }
  };

  const cancelMfa = () => {
    setMfaToken(null);
    setMfaCode('');
    setUseRecovery(false);
    setNotice('');
    setError('');
  };

  const isInstructor = role === 'instructor';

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

        {/* ── Left — full-height media & value proposition panel ── */}
        <div className="auth-split-media" style={{ position: 'relative', overflow: 'hidden', background: 'var(--bg-secondary)' }}>
          <img
            src={isInstructor ? '/assets/login-instructor-banner.jpg' : '/assets/login-student-banner.jpg'}
            onError={(e) => {
              e.currentTarget.src = isInstructor ? '/assets/instructor-2.jpg' : '/assets/hero-student.jpg';
            }}
            alt=""
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
          <div style={{
            position: 'absolute', inset: 0,
            background: 'linear-gradient(to right, rgba(7, 38, 31, 0.94) 0%, rgba(12, 59, 46, 0.72) 100%)',
            display: 'flex', flexDirection: 'column', justifyContent: 'center',
            padding: 'clamp(2rem, 5vw, 4rem)',
          }}>
            <div style={{ marginBottom: '1rem' }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 7,
                background: 'rgba(253, 224, 71, 0.15)', border: '1px solid rgba(253, 224, 71, 0.3)',
                borderRadius: 999, padding: '5px 14px', fontSize: '0.72rem',
                color: 'var(--highlight-text)', fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase',
              }}>
                {isInstructor ? t('instructorEyebrow') : t('studentEyebrow')}
              </span>
            </div>

            <h2 style={{
              fontFamily: 'Outfit, sans-serif', fontWeight: 800,
              fontSize: 'clamp(1.8rem, 3.2vw, 2.6rem)',
              color: 'var(--text-primary)', lineHeight: 1.2, marginBottom: '1rem',
            }}>
              {t.rich(isInstructor ? 'instructorHeadline' : 'studentHeadline', {
                br: () => <br />,
                hl: (chunks) => <Highlight color="var(--highlight-text)">{chunks}</Highlight>,
              })}
            </h2>

            <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: '0.92rem', lineHeight: 1.65, marginBottom: '1.75rem', maxWidth: 400 }}>
              {isInstructor
                ? t('instructorPitch')
                : t('studentPitch')}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {(isInstructor
                ? [t('instructorPoint1'), t('instructorPoint2'), t('instructorPoint3'), t('instructorPoint4')]
                : [t('studentPoint1'), t('studentPoint2'), t('studentPoint3'), t('studentPoint4')]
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
                {isInstructor ? t('instructorSignInTitle') : t('studentSignInTitle')}
              </h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                {isInstructor
                  ? t('instructorSignInBody')
                  : t('studentSignInBody')}
              </p>
            </div>

            {/* Consistent Role selector tabs */}
            <div style={{
              display: 'flex', background: 'var(--bg-secondary)',
              border: '1px solid var(--card-border)', borderRadius: 999,
              padding: 4, gap: 4, marginBottom: '1.5rem',
            }}>
              {(['student', 'instructor'] as const).map(r => (
                <button
                  key={r}
                  type="button"
                  id={`login-role-${r}`}
                  aria-pressed={role === r}
                  onClick={() => handleRoleChange(r)}
                  style={{
                    flex: 1, padding: '0.6rem 1rem', borderRadius: 999, border: 'none',
                    background: role === r ? 'var(--pine-deep)' : 'transparent',
                    color: role === r ? '#ffffff' : 'var(--text-secondary)',
                    fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer',
                    transition: 'all 0.2s', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                    boxShadow: role === r ? '0 4px 12px rgba(12, 59, 46, 0.25)' : 'none',
                  }}
                >
                  {r === 'student' ? <GraduationCap size={16} aria-hidden="true" /> : <UserCheck size={16} aria-hidden="true" />}
                  {r === 'student' ? t('iAmStudent') : t('iAmInstructor')}
                </button>
              ))}
            </div>

            {/* OAuth SSO */}
            <SsoButtons />

            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', margin: '1.25rem 0' }}>
              <div style={{ flex: 1, height: 1, background: 'var(--card-border)' }} />
              <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>{t('orEmail')}</span>
              <div style={{ flex: 1, height: 1, background: 'var(--card-border)' }} />
            </div>

            {/* Login Form */}
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {mfaToken ? (
                <div>
                  <label htmlFor="login-mfa-code" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
                    {useRecovery ? t('recoveryCode') : t('authCode')}
                  </label>
                  {notice && !useRecovery && (
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.83rem', margin: '0 0 8px' }}>{notice}</p>
                  )}
                  <input
                    id="login-mfa-code"
                    required
                    autoFocus
                    autoComplete="one-time-code"
                    inputMode={useRecovery ? 'text' : 'numeric'}
                    pattern={useRecovery ? undefined : '[0-9 ]{6,7}'}
                    maxLength={useRecovery ? 20 : 7}
                    className="input-field"
                    placeholder={useRecovery ? 'xxxx-xxxx' : '123456'}
                    value={mfaCode}
                    onChange={e => setMfaCode(e.target.value)}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
                    <button type="button" onClick={() => { setUseRecovery(v => !v); setMfaCode(''); }}
                      style={{ background: 'none', border: 'none', padding: 0, color: 'var(--accent-text)', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}>
                      {useRecovery ? t('useAuthenticator') : t('useRecoveryCode')}
                    </button>
                    <button type="button" onClick={cancelMfa}
                      style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', fontSize: '0.82rem', cursor: 'pointer' }}>
                      {t('startOver')}
                    </button>
                  </div>
                </div>
              ) : (
                <>
              <div>
                <label htmlFor="login-email" style={{ display: 'block', fontSize: '0.83rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>
                  {t('email')}
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  className="input-field"
                  placeholder="you@example.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                />
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label htmlFor="login-password" style={{ fontSize: '0.83rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {t('password')}
                  </label>
                  <Link href="/forgot-password" style={{ color: 'var(--accent-text)', fontSize: '0.82rem', textDecoration: 'none', fontWeight: 600 }}>
                    {t('forgotPassword')}
                  </Link>
                </div>
                <div style={{ position: 'relative' }}>
                  <input
                    id="login-password"
                    type={showPw ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    className="input-field"
                    placeholder="••••••••"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    style={{ paddingInlineEnd: '3rem' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(v => !v)}
                    style={{
                      position: 'absolute', insetInlineEnd: 12, top: '50%', transform: 'translateY(-50%)',
                      background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4,
                    }}
                    aria-label={showPw ? t('hidePassword') : t('showPassword')}
                    aria-pressed={showPw}
                  >
                    {showPw ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                  </button>
                </div>
              </div>
                </>
              )}

              {error && (
                <div role="alert" style={{
                  background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
                  borderRadius: 10, padding: '0.85rem 1rem', color: 'var(--error)', fontSize: '0.85rem',
                  display: 'flex', flexDirection: 'column', gap: 6,
                }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <span aria-hidden="true" style={{ fontSize: '1rem', lineHeight: 1 }}>⚠️</span>
                    <span>{error}</span>
                  </div>
                  {roleMismatch && (
                    <button
                      type="button"
                      onClick={() => handleRoleChange(role === 'student' ? 'instructor' : 'student')}
                      style={{
                        alignSelf: 'flex-start',
                        background: 'rgba(239,68,68,0.2)',
                        border: '1px solid rgba(239,68,68,0.4)',
                        color: 'var(--text-primary)',
                        borderRadius: 6,
                        padding: '4px 10px',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        marginTop: 2,
                      }}
                    >
                      {role === 'student' ? t('switchToInstructor') : t('switchToStudent')}
                    </button>
                  )}
                </div>
              )}

              <button
                id="login-submit"
                type="submit"
                disabled={loading}
                className="btn-primary"
                style={{
                  width: '100%', padding: '0.85rem', marginTop: '0.25rem',
                  opacity: loading ? 0.7 : 1, fontSize: '0.95rem',
                  borderRadius: 999, background: 'var(--pine-deep)',
                  cursor: loading ? 'not-allowed' : 'pointer',
                }}
              >
                {loading ? t('signingIn') : mfaToken ? t('verifyAndSignIn') : isInstructor ? t('signInInstructor') : t('signInStudent')}
              </button>
            </form>

            <p style={{ textAlign: 'center', marginTop: '1rem', fontSize: '0.88rem' }}>
              <Link href="/sso" style={{ color: 'var(--accent-text)', fontWeight: 700, textDecoration: 'none' }}>
                {t('ssoLink')}
              </Link>
            </p>

            <p style={{ textAlign: 'center', marginTop: '1.5rem', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
              {t('noAccount')}{' '}
              <Link href={`/register?role=${role}`} style={{ color: 'var(--accent-text)', fontWeight: 700, textDecoration: 'none' }}>
                {t('signUpFree')}
              </Link>
            </p>

            <p style={{ textAlign: 'center', marginTop: '1rem', color: 'var(--text-muted)', fontSize: '0.75rem', lineHeight: 1.5 }}>
              {t.rich('agreeSignIn', {
                terms: (chunks) => <Link href="/terms" style={{ color: 'var(--text-secondary)', textDecoration: 'underline' }}>{chunks}</Link>,
                privacy: (chunks) => <Link href="/privacy" style={{ color: 'var(--text-secondary)', textDecoration: 'underline' }}>{chunks}</Link>,
              })}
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

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)', color: 'var(--text-muted)' }}>
        <LoadingText />
      </div>
    }>
      <LoginContent />
    </Suspense>
  );
}
