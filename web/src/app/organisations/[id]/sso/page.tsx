'use client';

// An organisation's single sign-on (set up by Axumia staff) and its directory (SCIM) tokens (phase G).

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { ErrorState, LoadingState } from '@/components/ui/States';
import { authFetch } from '@/lib/auth';
import { useOrgData } from '@/components/organisations/useOrgData';

interface SsoView {
  connection: { issuer: string; client_id: string; email_domains: string[]; auto_join: boolean; status: string; redirect_uri: string } | null;
  scim_tokens: { id: string; label: string; created_at: string; last_used_at: string | null; revoked_at: string | null }[];
}

const card: React.CSSProperties = { background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '1rem' };
const field: React.CSSProperties = { borderRadius: 8, border: '1px solid var(--card-border)', padding: '0.45rem 0.6rem', background: 'var(--bg-secondary)', color: 'var(--text-primary)', font: 'inherit' };

export default function OrgSsoPage() {
  const t = useTranslations('orgEnterprise');
  const f = useFormatter();
  const { id } = useParams<{ id: string }>();
  const { data, failed, loading, reload } = useOrgData<SsoView>(`/api/organisations/${id}/sso`, `/organisations/${id}/sso`);
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<{ token: string; base_url: string } | null>(null);
  const [note, setNote] = useState('');

  if (loading) return <PageTemplate><LoadingState /></PageTemplate>;
  if (failed === 'denied') return <PageTemplate><p style={{ maxWidth: 700, margin: '3rem auto', padding: '0 1rem' }}>{t('ownersOnly')}</p></PageTemplate>;
  if (failed || !data) return <PageTemplate><ErrorState /></PageTemplate>;
  const c = data.connection;

  const make = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await authFetch(`/api/organisations/${id}/scim-tokens`, { method: 'POST', body: JSON.stringify({ label }) });
    if (r.ok) { setFresh(await r.json()); setLabel(''); reload(); } else setNote(t('failed'));
  };
  const revoke = async (tokenId: string) => {
    const r = await authFetch(`/api/organisations/${id}/scim-tokens/${tokenId}`, { method: 'DELETE' });
    setNote(r.ok ? t('tokenRevoked') : t('failed'));
    reload();
  };

  return (
    <PageTemplate>
      <div style={{ maxWidth: 860, margin: '0 auto', padding: '2rem 1rem', display: 'grid', gap: '1rem' }}>
        <Link href={`/organisations/${id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none' }}>
          <ArrowLeft aria-hidden="true" size={16} /> {t('back')}
        </Link>
        <h1 style={{ fontSize: '1.6rem', margin: 0 }}>{t('ssoTitle')}</h1>
        <section style={card} aria-labelledby="sso-conn">
          <h2 id="sso-conn" style={{ margin: '0 0 0.5rem', fontSize: '1.05rem' }}>{t('ssoConnection')}</h2>
          {!c ? <p style={{ margin: 0 }}>{t('ssoNone')}</p> : (
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.3rem 1rem' }}>
              <dt>{t('ssoStatus')}</dt><dd style={{ margin: 0 }}>{c.status === 'active' ? t('ssoOn') : t('ssoOff')}</dd>
              <dt>{t('ssoDomains')}</dt><dd style={{ margin: 0 }}>{c.email_domains.join(', ')}</dd>
              <dt>{t('ssoIssuer')}</dt><dd style={{ margin: 0, wordBreak: 'break-all' }}>{c.issuer}</dd>
              <dt>{t('ssoRedirect')}</dt><dd style={{ margin: 0, wordBreak: 'break-all' }}><code>{c.redirect_uri}</code></dd>
              <dt>{t('ssoAutoJoin')}</dt><dd style={{ margin: 0 }}>{c.auto_join ? t('yes') : t('no')}</dd>
            </dl>
          )}
          <p style={{ margin: '0.75rem 0 0', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>{t('ssoHowTo')}</p>
        </section>
        <section style={card} aria-labelledby="scim">
          <h2 id="scim" style={{ margin: '0 0 0.25rem', fontSize: '1.05rem' }}>{t('scimTitle')}</h2>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>{t('scimIntro')}</p>
          {fresh && (
            <div role="status" style={{ border: '1px solid var(--card-border)', borderRadius: 10, padding: '0.75rem', marginBottom: '0.75rem' }}>
              <p style={{ margin: '0 0 0.4rem', fontWeight: 700 }}>{t('tokenOnce')}</p>
              <p style={{ margin: 0 }}>{t('scimUrl')}: <code>{fresh.base_url}</code></p>
              <p style={{ margin: 0, wordBreak: 'break-all' }}>{t('scimToken')}: <code>{fresh.token}</code></p>
            </div>
          )}
          <form onSubmit={make} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginBottom: '0.75rem' }}>
            <label style={{ display: 'grid', gap: 4 }}>{t('tokenLabel')}<input required minLength={2} maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} style={field} /></label>
            <button type="submit" className="btn-primary">{t('makeToken')}</button>
          </form>
          {data.scim_tokens.length === 0 ? <p style={{ margin: 0 }}>{t('noTokens')}</p> : (
            <ul style={{ margin: 0, paddingInlineStart: '1.2rem', display: 'grid', gap: 6 }}>
              {data.scim_tokens.map((k) => (
                <li key={k.id}>
                  {k.label} · {t('tokenMade', { date: f.dateTime(new Date(k.created_at), { dateStyle: 'medium' }) })}
                  {k.last_used_at ? ` · ${t('tokenUsed', { date: f.dateTime(new Date(k.last_used_at), { dateStyle: 'medium' }) })}` : ''}
                  {k.revoked_at ? ` · ${t('tokenRevokedTag')}` : (
                    <> {' '}<button type="button" className="btn-ghost" onClick={() => revoke(k.id)} style={{ fontSize: '0.8rem', padding: '0.2rem 0.6rem' }}>{t('revoke')}</button></>
                  )}
                </li>
              ))}
            </ul>
          )}
          {note && <p role="status" style={{ margin: '0.5rem 0 0' }}>{note}</p>}
        </section>
      </div>
    </PageTemplate>
  );
}
