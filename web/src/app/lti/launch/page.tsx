'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AuthApiError, LtiTarget, startLtiSession, verifyMfa } from '@/lib/auth';
import { useAuth } from '@/context/AuthContext';
import LtiShell, { Spinner, buttonStyle } from '@/components/lti/LtiShell';

/** Where a finished launch goes inside the LMS frame. */
function destination(target: LtiTarget): string {
  if (target.kind === 'deep_link') return `/lti/deep-link/${target.requestId}`;
  if (!target.courseId) return '/lti/error?code=NO_RESOURCE';
  const lesson = target.lessonId ? `?lesson=${encodeURIComponent(target.lessonId)}` : '';
  return `/lti/learn/${target.courseId}${lesson}`;
}

/**
 * The LMS sends the learner here with a one-time code in the URL fragment. The code becomes a session
 * kept in this page's memory (the LMS iframe blocks cookies), then the page moves on in-app, so the
 * session stays.
 */
export default function LtiLaunchPage() {
  const router = useRouter();
  const { refresh } = useAuth();
  const started = useRef(false);
  const [mfa, setMfa] = useState<{ token: string; target: LtiTarget } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const launchCode = new URLSearchParams(window.location.hash.slice(1)).get('code');
    // Drop the code from the address bar and history straight away.
    window.history.replaceState(null, '', window.location.pathname);
    if (!launchCode) {
      router.replace('/lti/error?code=LTI_CODE_INVALID');
      return;
    }
    startLtiSession(launchCode)
      .then(async ({ target, result }) => {
        if (result.mfaRequired) {
          setMfa({ token: result.mfaToken, target });
          return;
        }
        await refresh();
        router.replace(destination(target));
      })
      .catch((err: unknown) => {
        const reason = err instanceof AuthApiError && err.code ? err.code : 'LAUNCH_FAILED';
        router.replace(`/lti/error?code=${encodeURIComponent(reason)}`);
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function submitMfa(e: React.FormEvent) {
    e.preventDefault();
    if (!mfa) return;
    setBusy(true);
    setError('');
    try {
      const value = code.trim();
      const result = await verifyMfa(
        mfa.token,
        /^\d{6}$/.test(value) ? { code: value } : { recoveryCode: value },
      );
      if (result.mfaRequired) throw new Error('That code did not work');
      await refresh();
      router.replace(destination(mfa.target));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That code did not work');
      setBusy(false);
    }
  }

  if (!mfa) {
    return (
      <LtiShell>
        <Spinner label="Opening your course…" />
      </LtiShell>
    );
  }
  return (
    <LtiShell title="Two-step sign-in">
      <form onSubmit={submitMfa}>
        <label htmlFor="lti-mfa" style={{ display: 'block', color: 'var(--text-secondary)', marginBottom: 8 }}>
          Your Axumia account uses 2-step sign-in. Enter the 6-digit code from your authenticator app, or
          a recovery code.
        </label>
        <input
          id="lti-mfa"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="one-time-code"
          inputMode="text"
          autoFocus
          style={{
            width: '100%',
            padding: '0.7rem',
            borderRadius: 10,
            border: '1px solid var(--card-border)',
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            marginBottom: 12,
          }}
        />
        {error && (
          <p role="alert" style={{ color: 'var(--error)', margin: '0 0 12px' }}>
            {error}
          </p>
        )}
        <button type="submit" disabled={busy || !code.trim()} style={buttonStyle}>
          {busy ? 'Checking…' : 'Continue'}
        </button>
      </form>
    </LtiShell>
  );
}
