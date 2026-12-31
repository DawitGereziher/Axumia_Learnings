'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { ApiError, privacyApi, type DeletionBlocker, type PrivacyStatus } from '@/lib/api';
import { clearSession } from '@/lib/auth';

const field: React.CSSProperties = {
  width: '100%',
  padding: '0.65rem 0.8rem',
  borderRadius: 10,
  background: 'var(--bg-secondary)',
  border: '1px solid var(--card-border)',
  color: 'var(--text-primary)',
  fontSize: '0.92rem',
};
const card: React.CSSProperties = {
  border: '1px solid var(--card-border)',
  borderRadius: 14,
  padding: '1.1rem 1.25rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.75rem',
};
const h3: React.CSSProperties = { fontWeight: 800, fontSize: '1rem', margin: 0, color: 'var(--text-primary)' };
const body: React.CSSProperties = { margin: 0, color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.55 };
const link: React.CSSProperties = { color: 'var(--accent-text)', textDecoration: 'underline' };

function errorText(err: unknown, fallback: string) {
  return err instanceof ApiError || err instanceof Error ? err.message || fallback : fallback;
}

/**
 * Privacy settings (phase 7): date of birth and terms when missing, guardian approval for
 * younger learners, marketing email choice, data download and account deletion.
 */
export default function PrivacyPanel() {
  const t = useTranslations('privacy');
  const ta = useTranslations('auth');
  const format = useFormatter();
  const uid = useId();
  const [status, setStatus] = useState<PrivacyStatus | null>(null);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await privacyApi.status());
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const day = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'long' });

  if (loadError) return <p role="alert" style={body}>{t('loadFailed')}</p>;
  if (!status) return <p role="status" style={body}>{t('loading')}</p>;

  return (
    <section aria-labelledby={`${uid}-h`} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: 620 }}>
      <div>
        <h2 id={`${uid}-h`} style={{ fontWeight: 800, fontSize: '1.2rem', margin: '0 0 0.35rem', color: 'var(--text-primary)' }}>
          {t('pageTitle')}
        </h2>
        <p style={body}>{t('intro')}</p>
      </div>

      {status.deletion_scheduled_for && (
        <KeepAccount date={day(status.deletion_scheduled_for)} onDone={load} />
      )}

      {(status.needs_age || status.needs_terms) && (
        <Onboarding status={status} onSaved={setStatus} />
      )}

      {status.needs_guardian && <Guardian status={status} onSent={load} day={day} />}
      {status.age_status === 'minor_consented' && (
        <p role="status" style={{ ...body, color: 'var(--success, var(--text-secondary))' }}>{t('guardianApproved')}</p>
      )}

      <Marketing initial={status.marketing_email} />
      <Export />
      {!status.deletion_scheduled_for && <Deletion graceDays={14} day={day} />}

      <p style={{ ...body, fontSize: '0.8rem' }}>
        {ta.rich('acceptTerms', {
          terms: (c) => <Link href="/terms" style={link}>{c}</Link>,
          privacy: (c) => <Link href="/privacy" style={link}>{c}</Link>,
        })}
      </p>
    </section>
  );
}

function Onboarding({ status, onSaved }: { status: PrivacyStatus; onSaved: (s: PrivacyStatus) => void }) {
  const t = useTranslations('privacy');
  const ta = useTranslations('auth');
  const uid = useId();
  const [birth, setBirth] = useState('');
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSaved(await privacyApi.onboarding({
        ...(status.needs_age ? { birth_date: birth } : {}),
        accept_terms: accept,
      }));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'TOO_YOUNG') {
        setError(ta('tooYoung', { minAge: status.limits.min_age }));
        clearSession();
        return;
      }
      setError(errorText(err, t('genericError')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} style={card} aria-labelledby={`${uid}-h`}>
      <h3 id={`${uid}-h`} style={h3}>{t('onboardingHeading')}</h3>
      {!status.needs_age && <p style={body}>{t('onboardingTermsChanged', { version: status.terms_version })}</p>}
      {status.needs_age && (
        <div>
          <label htmlFor={`${uid}-birth`} style={{ display: 'block', fontWeight: 700, fontSize: '0.85rem', marginBottom: 6 }}>{ta('birthDate')}</label>
          <input id={`${uid}-birth`} type="date" required value={birth} max={new Date().toISOString().slice(0, 10)}
            autoComplete="bday" aria-describedby={`${uid}-birth-hint`} onChange={(e) => setBirth(e.target.value)} style={field} />
          <p id={`${uid}-birth-hint`} style={{ ...body, fontSize: '0.78rem', marginTop: 6 }}>
            {ta('birthDateHint', { consentAge: status.limits.consent_age })}
          </p>
        </div>
      )}
      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: '0.88rem', color: 'var(--text-primary)' }}>
        <input type="checkbox" required checked={accept} onChange={(e) => setAccept(e.target.checked)} style={{ marginTop: 3, minWidth: 20, minHeight: 20 }} />
        <span>
          {ta.rich('acceptTerms', {
            terms: (c) => <Link href="/terms" target="_blank" style={link}>{c}</Link>,
            privacy: (c) => <Link href="/privacy" target="_blank" style={link}>{c}</Link>,
          })}
        </span>
      </label>
      {error && <p role="alert" style={{ ...body, color: 'var(--error)' }}>{error}</p>}
      <div>
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? t('saving') : t('save')}</button>
      </div>
    </form>
  );
}

function Guardian({ status, onSent, day }: { status: PrivacyStatus; onSent: () => void; day: (iso: string) => string }) {
  const t = useTranslations('privacy');
  const uid = useId();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const pending = status.guardian_request?.status === 'pending' ? status.guardian_request : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const sent = await privacyApi.requestGuardian(email);
      setNote(t('guardianSent', { email: sent.email_masked, date: day(sent.expires_at) }));
      setEmail('');
      onSent();
    } catch (err) {
      setError(errorText(err, t('genericError')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} style={card} aria-labelledby={`${uid}-h`}>
      <h3 id={`${uid}-h`} style={h3}>{t('guardianHeading')}</h3>
      <p style={body}>{t('guardianIntro', { consentAge: status.limits.consent_age })}</p>
      {pending && !note && (
        <p role="status" style={body}>{t('guardianPending', { email: pending.email_masked, date: day(pending.expires_at) })}</p>
      )}
      {note && <p role="status" style={body}>{note}</p>}
      <div>
        <label htmlFor={`${uid}-email`} style={{ display: 'block', fontWeight: 700, fontSize: '0.85rem', marginBottom: 6 }}>{t('guardianEmail')}</label>
        <input id={`${uid}-email`} type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} style={field} />
      </div>
      {error && <p role="alert" style={{ ...body, color: 'var(--error)' }}>{error}</p>}
      <div>
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? t('guardianSending') : t('guardianSend')}</button>
      </div>
    </form>
  );
}

function Marketing({ initial }: { initial: boolean }) {
  const t = useTranslations('privacy');
  const uid = useId();
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const toggle = async (next: boolean) => {
    setBusy(true);
    setNote('');
    try {
      await privacyApi.setMarketing(next);
      setOn(next);
      setNote(t('saved'));
    } catch (err) {
      setNote(errorText(err, t('genericError')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={card}>
      <h3 id={`${uid}-h`} style={h3}>{t('marketingHeading')}</h3>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: '0.9rem', color: 'var(--text-primary)' }}>
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => void toggle(e.target.checked)} style={{ minWidth: 20, minHeight: 20 }} />
        {t('marketingLabel')}
      </label>
      {note && <p role="status" style={{ ...body, fontSize: '0.8rem' }}>{note}</p>}
    </div>
  );
}

function Export() {
  const t = useTranslations('privacy');
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await privacyApi.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `axumia-my-data-${data.generated_at.slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(errorText(err, t('genericError')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={card} aria-labelledby={`${uid}-h`} role="group">
      <h3 id={`${uid}-h`} style={h3}>{t('exportHeading')}</h3>
      <p style={body}>{t('exportBody')}</p>
      {error && <p role="alert" style={{ ...body, color: 'var(--error)' }}>{error}</p>}
      <div>
        <button type="button" className="btn-secondary" onClick={() => void download()} disabled={busy}>
          {busy ? t('exportWorking') : t('exportAction')}
        </button>
      </div>
    </div>
  );
}

function Deletion({ graceDays, day }: { graceDays: number; day: (iso: string) => string }) {
  const t = useTranslations('privacy');
  const uid = useId();
  const [stage, setStage] = useState<'idle' | 'code' | 'done'>('idle');
  const [blockers, setBlockers] = useState<DeletionBlocker[]>([]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [doneText, setDoneText] = useState('');

  const start = async () => {
    setBusy(true);
    setError('');
    try {
      const { blockers: open } = await privacyApi.deletionBlockers();
      setBlockers(open);
      if (open.length) return;
      await privacyApi.requestDeletion();
      setStage('code');
    } catch (err) {
      setError(errorText(err, t('genericError')));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { scheduled_for } = await privacyApi.confirmDeletion(code);
      setDoneText(t('deleteScheduled', { date: day(scheduled_for) }));
      setStage('done');
      clearSession();
    } catch (err) {
      setError(errorText(err, t('genericError')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ ...card, borderColor: 'var(--error)' }} role="group" aria-labelledby={`${uid}-h`}>
      <h3 id={`${uid}-h`} style={h3}>{t('deleteHeading')}</h3>
      <p style={body}>{t('deleteBody', { days: graceDays })}</p>
      {blockers.length > 0 && (
        <div role="alert">
          <p style={body}>{t('deleteBlocked')}</p>
          <ul style={{ ...body, paddingInlineStart: '1.2rem' }}>
            {blockers.map((b) => <li key={b.code}>{b.message}</li>)}
          </ul>
        </div>
      )}
      {stage === 'idle' && (
        <div>
          <button type="button" className="btn-secondary" onClick={() => void start()} disabled={busy}
            style={{ color: 'var(--error)', borderColor: 'var(--error)' }}>
            {busy ? t('deleteSendingCode') : t('deleteStart')}
          </button>
        </div>
      )}
      {stage === 'code' && (
        <form onSubmit={confirm} style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <p role="status" style={body}>{t('deleteCodeSent')}</p>
          <label htmlFor={`${uid}-code`} style={{ fontWeight: 700, fontSize: '0.85rem' }}>{t('deleteCode')}</label>
          <input id={`${uid}-code`} inputMode="numeric" pattern="\d{6}" maxLength={6} required autoComplete="one-time-code"
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} style={{ ...field, maxWidth: 200, letterSpacing: '0.3em' }} />
          <div>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? t('deleteConfirming') : t('deleteConfirm')}
            </button>
          </div>
        </form>
      )}
      {stage === 'done' && <p role="status" style={body}>{doneText}</p>}
      {error && <p role="alert" style={{ ...body, color: 'var(--error)' }}>{error}</p>}
    </div>
  );
}

function KeepAccount({ date, onDone }: { date: string; onDone: () => void }) {
  const t = useTranslations('privacy');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const keep = async () => {
    setBusy(true);
    setError('');
    try {
      await privacyApi.cancelDeletion();
      onDone();
    } catch (err) {
      setError(errorText(err, t('genericError')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="alert" style={{ ...card, borderColor: 'var(--error)' }}>
      <p style={{ ...body, color: 'var(--text-primary)', fontWeight: 700 }}>{t('deleteScheduledBanner', { date })}</p>
      {error && <p style={{ ...body, color: 'var(--error)' }}>{error}</p>}
      <div>
        <button type="button" className="btn-primary" onClick={() => void keep()} disabled={busy}>{t('keepAccount')}</button>
      </div>
    </div>
  );
}
