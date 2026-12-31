'use client';

// The organisations someone belongs to (checklist part 33).

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Building2 } from 'lucide-react';
import PageTemplate from '@/components/PageTemplate';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { useAuth } from '@/context/AuthContext';
import { orgJson, post, type OrgRole } from '@/lib/organisations';

interface Row { id: string; name: string; status: string; role: OrgRole }

export default function OrganisationsPage() {
  const t = useTranslations('organisations');
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!isLoading && !user) router.push('/login?redirect=%2Forganisations');
  }, [isLoading, user, router]);

  const load = useCallback(() => {
    setError(false);
    orgJson<Row[]>('/mine').then(setRows).catch(() => setError(true));
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (user) load(); }, [user, load]);

  const leave = async (r: Row) => {
    if (!confirm(t('leaveConfirm', { name: r.name }))) return;
    try {
      await orgJson(`/${r.id}/leave`, post({}));
      setNotice(t('left', { name: r.name }));
      load();
    } catch (e) {
      setNotice((e instanceof Error && e.message) || t('leaveFailed'));
    }
  };

  return (
    <PageTemplate>
      <div style={{ maxWidth: 820, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Building2 aria-hidden="true" size={26} /> {t('title')}
        </h1>
        {notice && <p role="status" style={{ fontSize: '0.88rem' }}>{notice}</p>}
        {error ? <ErrorState body={t('loadFailed')} onRetry={load} /> : !rows ? <LoadingState /> : rows.length === 0 ? (
          <EmptyState title={t('noneTitle')} body={t('noneBody')} icon={<Building2 size={36} />} />
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.75rem' }}>
            {rows.map((r) => (
              <li key={r.id} style={{ border: '1px solid var(--card-border)', borderRadius: 14, padding: '1rem', display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <div>
                  <strong>{r.name}</strong>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {t(`role.${r.role}`)}{r.status !== 'active' ? ` · ${t('suspended')}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  {r.role !== 'member' && <Link href={`/organisations/${r.id}`} className="btn-primary" style={{ padding: '0.4rem 0.9rem', fontSize: '0.82rem' }}>{t('manage')}</Link>}
                  <button type="button" className="btn-ghost" onClick={() => leave(r)} style={{ padding: '0.4rem 0.9rem', fontSize: '0.82rem', borderRadius: 999 }}>{t('leave')}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p style={{ marginTop: '1.5rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('whatTheySee')}</p>
      </div>
    </PageTemplate>
  );
}
