'use client';

// The public skills map (phase A): subjects, grades, units and skills.

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Network } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import PageTemplate from '@/components/PageTemplate';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/States';
import { API } from '@/lib/auth';
import { skillName, type SkillNode } from '@/lib/practice';

function Tree({ nodes, parent, locale, depth }: { nodes: SkillNode[]; parent: string; locale: string; depth: number }) {
  const kids = nodes.filter((n) => n.parent_id === parent).sort((a, b) => a.position - b.position);
  if (kids.length === 0) return null;
  return (
    <ul style={{ listStyle: depth === 0 ? 'none' : 'disc', margin: depth === 0 ? 0 : '0.2rem 0 0.4rem', paddingLeft: depth === 0 ? 0 : '1.2rem' }}>
      {kids.map((k) => {
        const hasKids = nodes.some((n) => n.parent_id === k.id);
        return (
          <li key={k.id} style={{ margin: '0.2rem 0' }}>
            {hasKids ? (
              <details open={depth === 0}>
                <summary style={{ cursor: 'pointer', fontWeight: depth === 0 ? 700 : 600 }}>{skillName(k, locale)}</summary>
                <Tree nodes={nodes} parent={k.id} locale={locale} depth={depth + 1} />
              </details>
            ) : (
              <span>{skillName(k, locale)}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function SkillsMapPage() {
  const t = useTranslations('pages.skillsMap');
  const locale = useLocale();
  const [skills, setSkills] = useState<SkillNode[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [framework, setFramework] = useState<'curriculum' | 'job'>('curriculum');
  const [q, setQ] = useState('');

  const load = () => {
    setFailed(false);
    fetch(`${API}/api/skills`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((d) => setSkills(d.skills ?? []))
      .catch(() => setFailed(true));
  };
  useEffect(load, []);

  const shown = useMemo(() => {
    const all = (skills ?? []).filter((s) => s.framework === framework);
    const needle = q.trim().toLowerCase();
    if (!needle) return all;
    // Keep matches and every skill above them, so the tree still reads
    const byId = new Map(all.map((s) => [s.id, s]));
    const keep = new Set<string>();
    for (const s of all) {
      if (!skillName(s, locale).toLowerCase().includes(needle) && !s.name.toLowerCase().includes(needle)) continue;
      let cur: SkillNode | undefined = s;
      while (cur && !keep.has(cur.id)) {
        keep.add(cur.id);
        cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
      }
    }
    return all.filter((s) => keep.has(s.id));
  }, [skills, framework, q, locale]);

  const roots = shown.filter((s) => !s.parent_id).sort((a, b) => a.position - b.position);

  return (
    <PageTemplate>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '2rem 1rem 3rem' }}>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Network aria-hidden="true" size={26} /> {t('title')}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem' }}>{t('intro')}</p>
        <p style={{ margin: '0 0 1rem' }}>
          <Link href="/practice" style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{t('practiceLink')}</Link>
        </p>

        <div role="group" aria-label={t('frameworkLabel')} style={{ display: 'flex', gap: 8, marginBottom: '0.75rem', flexWrap: 'wrap' }}>
          {(['curriculum', 'job'] as const).map((f) => (
            <button key={f} type="button" onClick={() => setFramework(f)} aria-pressed={framework === f}
              className={framework === f ? 'btn-primary' : 'btn-ghost'}>
              {t(`framework.${f}`)}
            </button>
          ))}
        </div>
        <label htmlFor="skill-search" className="sr-only">{t('search')}</label>
        <input id="skill-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')}
          style={{ width: '100%', maxWidth: 420, padding: '0.6rem 0.8rem', borderRadius: 10, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', marginBottom: '1.25rem' }} />

        {failed ? (
          <ErrorState onRetry={load} />
        ) : !skills ? (
          <LoadingState />
        ) : roots.length === 0 ? (
          <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {roots.map((r) => (
              <section key={r.id} aria-label={skillName(r, locale)} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 14, padding: '1rem 1.1rem' }}>
                <h2 style={{ fontSize: '1.1rem', fontWeight: 800, margin: '0 0 0.4rem' }}>{skillName(r, locale)}</h2>
                {r.description && <p style={{ margin: '0 0 0.5rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{r.description}</p>}
                <Tree nodes={shown} parent={r.id} locale={locale} depth={0} />
              </section>
            ))}
          </div>
        )}
      </div>
    </PageTemplate>
  );
}
