'use client';

// Public check of a skill or exam badge (phase F, docs/CREDENTIALS.md).

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { LoadingState } from '@/components/ui/States';
import { API } from '@/lib/auth';

interface Check {
  number: string;
  kind: string;
  status: string;
  valid: boolean;
  signature_valid: boolean;
  title: string;
  description: string;
  recipient_name: string;
  score_percent: number | null;
  supervised_by: string | null;
  issued_at: string;
  revoked_at: string | null;
  revocation_reason: string | null;
  issuer_name: string;
  credential_url: string;
}

export default function VerifyBadgePage() {
  const t = useTranslations('badges');
  const format = useFormatter();
  const { number } = useParams<{ number: string }>();
  const [c, setC] = useState<Check | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    fetch(`${API}/api/credentials/badges/${encodeURIComponent(number)}/verify`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(setC)
      .catch(() => setMissing(true));
  }, [number]);

  if (!c && !missing) return <PageTemplate><LoadingState /></PageTemplate>;
  return (
    <PageTemplate>
      <div style={{ maxWidth: 640, margin: '3rem auto', padding: '0 1rem' }}>
        {missing || !c ? (
          <p role="alert">{t('notFound')}</p>
        ) : (
          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.5rem' }}>
            <p style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: '1.2rem', margin: '0 0 1rem', color: c.valid ? 'var(--success)' : 'var(--error)' }}>
              {c.valid ? <ShieldCheck aria-hidden="true" /> : <ShieldAlert aria-hidden="true" />}
              {c.valid ? t('valid') : c.status === 'revoked' ? t('revokedTitle') : t('invalid')}
            </p>
            <h1 style={{ fontSize: '1.4rem', margin: '0 0 0.5rem' }}>{c.title}</h1>
            <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)' }}>{c.description}</p>
            <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '0.4rem 1rem', margin: 0 }}>
              <dt style={{ fontWeight: 600 }}>{t('awardedTo')}</dt><dd style={{ margin: 0 }}>{c.recipient_name}</dd>
              <dt style={{ fontWeight: 600 }}>{t('issuedBy')}</dt><dd style={{ margin: 0 }}>{c.issuer_name}</dd>
              <dt style={{ fontWeight: 600 }}>{t('issuedOn')}</dt><dd style={{ margin: 0 }}>{format.dateTime(new Date(c.issued_at), { dateStyle: 'long' })}</dd>
              {c.score_percent !== null && (<><dt style={{ fontWeight: 600 }}>{t('score')}</dt><dd style={{ margin: 0 }}>{c.score_percent}%</dd></>)}
              {c.kind === 'exam' && (<><dt style={{ fontWeight: 600 }}>{t('sitting')}</dt><dd style={{ margin: 0 }}>{c.supervised_by ? t('supervisedBy', { org: c.supervised_by }) : t('unsupervised')}</dd></>)}
              <dt style={{ fontWeight: 600 }}>{t('number')}</dt><dd style={{ margin: 0, fontFamily: 'monospace' }}>{c.number}</dd>
              {c.revoked_at && (<><dt style={{ fontWeight: 600 }}>{t('revokedOn')}</dt><dd style={{ margin: 0 }}>{format.dateTime(new Date(c.revoked_at), { dateStyle: 'long' })}{c.revocation_reason ? ` (${c.revocation_reason})` : ''}</dd></>)}
            </dl>
            <p style={{ margin: '1rem 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              {c.signature_valid ? t('signatureOk') : t('signatureBad')} <a href={c.credential_url}>{t('credentialLink')}</a>
            </p>
          </div>
        )}
      </div>
    </PageTemplate>
  );
}
