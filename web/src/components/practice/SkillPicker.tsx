'use client';

// Choose skills from the skills map (phase A): search, then tick. Used to tag lessons, quiz
// questions and bank questions.

import React, { useId, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { skillName, type SkillNode } from '@/lib/practice';

export function useSkillPath(skills: SkillNode[]) {
  const locale = useLocale();
  return useMemo(() => {
    const byId = new Map(skills.map((s) => [s.id, s]));
    return (id: string) => {
      const parts: string[] = [];
      let cur = byId.get(id);
      while (cur && parts.length < 6) {
        parts.unshift(skillName(cur, locale));
        cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
      }
      return parts.join(' › ');
    };
  }, [skills, locale]);
}

export default function SkillPicker({
  skills,
  selected,
  onChange,
  label,
  single = false,
}: {
  skills: SkillNode[];
  selected: string[];
  onChange: (ids: string[]) => void;
  label: string;
  single?: boolean;
}) {
  const t = useTranslations('ui.skillPicker');
  const id = useId();
  const [q, setQ] = useState('');
  const path = useSkillPath(skills);
  const parents = useMemo(() => new Set(skills.map((s) => s.parent_id).filter(Boolean)), [skills]);
  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    return skills
      .filter((s) => !parents.has(s.id))
      .filter((s) => path(s.id).toLowerCase().includes(needle))
      .slice(0, 25);
  }, [q, skills, parents, path]);

  const toggle = (sid: string) => {
    if (single) onChange(selected.includes(sid) ? [] : [sid]);
    else onChange(selected.includes(sid) ? selected.filter((x) => x !== sid) : [...selected, sid]);
  };

  return (
    <div>
      <div style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: 4 }} id={`${id}-label`}>{label}</div>
      {selected.length > 0 ? (
        <ul aria-labelledby={`${id}-label`} style={{ listStyle: 'none', margin: '0 0 0.5rem', padding: 0, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {selected.map((sid) => (
            <li key={sid} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.25rem 0.6rem', borderRadius: 999, background: 'var(--accent-soft)', fontSize: '0.82rem' }}>
              {path(sid) || sid}
              <button type="button" onClick={() => toggle(sid)} aria-label={t('remove', { name: path(sid) })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-primary)', fontWeight: 800 }}>×</button>
            </li>
          ))}
        </ul>
      ) : (
        <p style={{ margin: '0 0 0.5rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>{t('none')}</p>
      )}
      <label htmlFor={`${id}-search`} className="sr-only">{t('search')}</label>
      <input id={`${id}-search`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')}
        style={{ width: '100%', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }} />
      {matches.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '0.4rem 0 0', padding: 0, maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 8 }}>
          {matches.map((s) => (
            <li key={s.id} style={{ padding: '0.35rem 0.6rem', borderBottom: '1px solid var(--border-subtle)' }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer', fontSize: '0.85rem' }}>
                <input type={single ? 'radio' : 'checkbox'} name={`${id}-pick`} checked={selected.includes(s.id)} onChange={() => toggle(s.id)} />
                {path(s.id)}
              </label>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && matches.length === 0 && (
        <p style={{ margin: '0.4rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>{t('noMatch')}</p>
      )}
    </div>
  );
}
