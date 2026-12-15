'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Download, Loader2, Smartphone } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { useAuth } from '@/context/AuthContext';

interface Status {
  enabled: boolean;
  pending: boolean;
  recoveryCodesRemaining: number;
  sessionVerified: boolean;
}

type Mode = 'idle' | 'setup' | 'codes' | 'disable' | 'regenerate';

async function call<T = Record<string, unknown>>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await authFetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || body.message || 'Something went wrong. Please try again.');
  return body as T;
}

/** Groups a base32 secret in fours so it is easier to type into an authenticator app. */
function groupSecret(secret: string) {
  return secret.replace(/(.{4})/g, '$1 ').trim();
}

const box: React.CSSProperties = {
  background: 'var(--bg-secondary)',
  border: '1px solid var(--card-border)',
  borderRadius: 20,
  padding: '1.75rem',
};
const input: React.CSSProperties = {
  padding: '0.7rem 0.9rem',
  background: 'var(--card-bg)',
  border: '1px solid var(--card-border)',
  borderRadius: 10,
  color: 'var(--text-primary)',
  fontSize: '0.9rem',
  outline: 'none',
};
const primary: React.CSSProperties = {
  background: 'var(--pine-deep)', color: '#fff', border: 'none', borderRadius: 10,
  padding: '0.6rem 1.2rem', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer',
};
const quiet: React.CSSProperties = {
  background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--card-border)',
  borderRadius: 10, padding: '0.6rem 1rem', fontSize: '0.82rem', cursor: 'pointer',
};

/**
 * Two-step verification with an authenticator app (TOTP, RFC 6238), backed by D-auth:
 * set up → confirm with a code → save recovery codes; regenerate codes; turn off with password + code.
 */
export default function TwoStepVerification() {
  const { refresh } = useAuth();
  const [status, setStatus] = useState<Status | null>(null);
  const [mode, setMode] = useState<Mode>('idle');
  const [secret, setSecret] = useState('');
  const [otpauthUrl, setOtpauthUrl] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<'secret' | 'codes' | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await call<Status>('/auth/mfa/status'));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // Loading status is a subscription to server state; the setState happens after the request resolves.
    void Promise.resolve().then(load);
  }, [load]);

  const reset = () => {
    setMode('idle');
    setCode('');
    setPassword('');
    setError('');
  };

  const copy = (text: string, what: 'secret' | 'codes') => {
    navigator.clipboard?.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(null), 2000);
  };

  const downloadCodes = () => {
    const blob = new Blob(
      [`AXumia Learnings recovery codes\nEach code works once.\n\n${recoveryCodes.join('\n')}\n`],
      { type: 'text/plain' },
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'axumia-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const startSetup = () => run(async () => {
    const body = await call<{ secret: string; otpauthUrl: string }>('/auth/mfa/totp/setup', { method: 'POST' });
    setSecret(body.secret);
    setOtpauthUrl(body.otpauthUrl);
    setCode('');
    setMode('setup');
  });

  const confirmSetup = () => run(async () => {
    const body = await call<{ recoveryCodes: string[] }>('/auth/mfa/totp/confirm', {
      method: 'POST',
      body: JSON.stringify({ code: code.replace(/\s+/g, '') }),
    });
    setRecoveryCodes(body.recoveryCodes);
    setSecret('');
    setOtpauthUrl('');
    setMode('codes');
    await Promise.all([load(), refresh()]);
  });

  const regenerate = () => run(async () => {
    const body = await call<{ recoveryCodes: string[] }>('/auth/mfa/recovery-codes', {
      method: 'POST',
      body: JSON.stringify({ code: code.replace(/\s+/g, '') }),
    });
    setRecoveryCodes(body.recoveryCodes);
    setMode('codes');
    await load();
  });

  const disable = () => run(async () => {
    await call('/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ password, code: code.replace(/\s+/g, '') }),
    });
    reset();
    await Promise.all([load(), refresh()]);
  });

  const enabled = Boolean(status?.enabled);
  const codeField = (
    <input
      aria-label="6-digit code"
      inputMode="numeric"
      autoComplete="one-time-code"
      placeholder="123456"
      maxLength={7}
      value={code}
      onChange={(e) => setCode(e.target.value)}
      style={{ ...input, width: 140, letterSpacing: '0.2em', textAlign: 'center' }}
    />
  );

  return (
    <div style={box}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
        <div>
          <h3 style={{ fontWeight: 800, fontSize: '1.05rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <Smartphone size={18} color="#10b981" /> Two-step verification
          </h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: '0.35rem 0 0' }}>
            Sign in with your password and a code from an authenticator app such as Google Authenticator,
            Microsoft Authenticator or 1Password. Instructors need it to request payouts, and admins to use the admin area.
          </p>
        </div>
        <span style={{
          background: enabled ? 'rgba(16,185,129,0.15)' : 'rgba(148,163,184,0.15)',
          color: enabled ? '#34d399' : '#94a3b8',
          border: `1px solid ${enabled ? 'rgba(16,185,129,0.3)' : 'rgba(148,163,184,0.2)'}`,
          padding: '0.2rem 0.65rem', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap',
        }}>
          {status === null ? '…' : enabled ? 'ON' : 'OFF'}
        </span>
      </div>

      {enabled && mode === 'idle' && (
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: '0 0 1rem' }}>
          {status!.recoveryCodesRemaining} recovery codes left.
          {!status!.sessionVerified && ' This browser signed in without a code; sign in again with one to reach payouts and admin pages.'}
        </p>
      )}

      {mode === 'idle' && (
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          {!enabled ? (
            <button type="button" style={primary} disabled={busy || status === null} onClick={startSetup}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : 'Set up authenticator app'}
            </button>
          ) : (
            <>
              <button type="button" style={quiet} onClick={() => { reset(); setMode('regenerate'); }}>New recovery codes</button>
              <button type="button" style={{ ...quiet, color: '#ef4444', borderColor: 'rgba(239,68,68,0.3)' }} onClick={() => { reset(); setMode('disable'); }}>
                Turn off
              </button>
            </>
          )}
        </div>
      )}

      {mode === 'setup' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <ol style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', paddingInlineStart: '1.1rem', margin: 0, lineHeight: 1.6 }}>
            <li>
              In your authenticator app, add an account and enter this key, or on this phone{' '}
              <a href={otpauthUrl} style={{ color: 'var(--accent-text)', fontWeight: 600 }}>open it in the app</a>.
            </li>
            <li>Type the 6-digit code the app shows.</li>
          </ol>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
            background: 'var(--card-bg)', padding: '0.6rem 0.85rem', borderRadius: 8,
            border: '1px solid var(--card-border)', fontFamily: 'monospace', fontSize: '0.92rem', color: 'var(--text-primary)',
          }}>
            <span style={{ wordBreak: 'break-all' }}>{groupSecret(secret)}</span>
            <button type="button" aria-label="Copy key" onClick={() => copy(secret, 'secret')}
              style={{ background: 'none', border: 'none', color: 'var(--accent-text)', cursor: 'pointer' }}>
              {copied === 'secret' ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {codeField}
            <button type="button" style={primary} disabled={busy || code.replace(/\s+/g, '').length !== 6} onClick={confirmSetup}>
              {busy ? 'Checking…' : 'Turn on'}
            </button>
            <button type="button" style={quiet} onClick={reset}>Cancel</button>
          </div>
        </div>
      )}

      {mode === 'codes' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <p style={{ color: 'var(--text-primary)', fontSize: '0.85rem', margin: 0, fontWeight: 600 }}>
            Save these recovery codes somewhere safe. Each one signs you in once if you lose your phone.
            They will not be shown again.
          </p>
          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.4rem',
            background: 'var(--card-bg)', padding: '0.85rem', borderRadius: 10,
            border: '1px solid var(--card-border)', fontFamily: 'monospace', fontSize: '0.9rem', color: 'var(--text-primary)',
          }}>
            {recoveryCodes.map((c) => <span key={c}>{c}</span>)}
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" style={quiet} onClick={() => copy(recoveryCodes.join('\n'), 'codes')}>
              {copied === 'codes' ? 'Copied' : 'Copy'}
            </button>
            <button type="button" style={quiet} onClick={downloadCodes}><Download size={13} /> Download</button>
            <button type="button" style={primary} onClick={() => { setRecoveryCodes([]); reset(); }}>I saved them</button>
          </div>
        </div>
      )}

      {mode === 'regenerate' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', margin: 0 }}>
            Enter a code from your authenticator app. Your old recovery codes stop working.
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {codeField}
            <button type="button" style={primary} disabled={busy || !code.trim()} onClick={regenerate}>Make new codes</button>
            <button type="button" style={quiet} onClick={reset}>Cancel</button>
          </div>
        </div>
      )}

      {mode === 'disable' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', margin: 0 }}>
            Turning it off signs you out on every device. Accounts that sign in only with Google can leave the password empty.
          </p>
          <input type="password" autoComplete="current-password" placeholder="Password" value={password}
            onChange={(e) => setPassword(e.target.value)} style={{ ...input, maxWidth: 280 }} />
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {codeField}
            <button type="button" style={{ ...primary, background: '#ef4444' }} disabled={busy || !code.trim()} onClick={disable}>
              Turn off
            </button>
            <button type="button" style={quiet} onClick={reset}>Cancel</button>
          </div>
        </div>
      )}

      {error && <p role="alert" style={{ color: '#f87171', fontSize: '0.83rem', margin: '0.85rem 0 0' }}>{error}</p>}
    </div>
  );
}
