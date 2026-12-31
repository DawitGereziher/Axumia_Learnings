'use client';

// An invitation to join an organisation (checklist part 33). It says what the organisation will
// see before anyone joins, and only the invited email address can accept it.

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { Building2 } from 'lucide-react';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { orgJson, post } from '@/lib/organisations';

interface Preview { organisation: string; role: string; invited_by: string | null; email_hint: string; expires_at: string; accepted: boolean }

function Invite() {
  const t = useTranslations('organisations');
  const format = useFormatter();
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const { user, isLoading } = useAuth();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError(t('inviteMissing'));
      return;
    }
    orgJson<Preview>('/invites/preview', post({ token }), t('inviteGone'))
      .then(setPreview)
      .catch((e: Error) => setError(e.message));
  }, [token, t]);

  const accept = async () => {
    setBusy(true);
    setError('');
    try {
      await orgJson('/invites/accept', post({ token }), t('acceptFailed'));
      router.push('/organisations');
    } catch (e) {
      setError((e instanceof Error && e.message) || t('acceptFailed'));
      setBusy(false);
    }
  };

  const back = `/organisations/invite?token=${encodeURIComponent(token)}`;
  return (
    <div style={{ maxWidth: 620, margin: '0 auto', padding: '3rem 1rem' }}>
      <h1 style={{ fontSize: 'clamp(1.4rem, 3vw, 1.8rem)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 10 }}>
        <Building2 aria-hidden="true" size={24} /> {preview ? t('inviteTitle', { name: preview.organisation }) : t('inviteTitleGeneric')}
      </h1>
      {error && !preview ? <ErrorState body={error} /> : !preview ? <LoadingState /> : (
        <div style={{ display: 'grid', gap: '0.9rem', lineHeight: 1.6 }}>
          <p style={{ margin: 0 }}>
            {preview.invited_by
              ? t('inviteBodyBy', { who: preview.invited_by, name: preview.organisation, role: t(`roleArticle.${preview.role}`) })
              : t('inviteBody', { name: preview.organisation, role: t(`roleArticle.${preview.role}`) })}
          </p>
          <div style={{ border: '1px solid var(--card-border)', borderRadius: 12, padding: '0.9rem 1rem' }}>
            <p style={{ margin: '0 0 0.4rem', fontWeight: 700 }}>{t('willSeeTitle', { name: preview.organisation })}</p>
            <ul style={{ margin: 0, paddingInlineStart: '1.2rem', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              <li>{t('willSee1')}</li>
              <li>{t('willSee2')}</li>
              <li>{t('willNotSee')}</li>
            </ul>
          </div>
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            {t('inviteFor', { email: preview.email_hint, date: format.dateTime(new Date(preview.expires_at), { dateStyle: 'medium' }) })}
          </p>
          {preview.accepted ? (
            <p style={{ margin: 0 }}>{t('alreadyUsed')} <Link href="/organisations">{t('title')}</Link></p>
          ) : isLoading ? null : user ? (
            <button type="button" className="btn-primary" disabled={busy} onClick={accept} style={{ justifySelf: 'start' }}>{t('join', { name: preview.organisation })}</button>
          ) : (
            <p style={{ margin: 0 }}>
              <Link href={`/login?redirect=${encodeURIComponent(back)}`} className="btn-primary">{t('signInToJoin')}</Link>{' '}
              <Link href={`/register?redirect=${encodeURIComponent(back)}`} style={{ marginInlineStart: 8 }}>{t('createAccount')}</Link>
            </p>
          )}
          {error && <p role="alert" style={{ color: 'var(--error)', margin: 0 }}>{error}</p>}
        </div>
      )}
    </div>
  );
}

export default function InvitePage() {
  return (
    <PageTemplate>
      <Suspense fallback={<LoadingState />}><Invite /></Suspense>
    </PageTemplate>
  );
}
