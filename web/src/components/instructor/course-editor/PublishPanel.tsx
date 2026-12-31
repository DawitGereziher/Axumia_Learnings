'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { CheckCircle2, Circle, AlertTriangle } from 'lucide-react';
import { EditorTab, Readiness, ReadinessItem } from './types';
import { hint, panel, panelTitle, smallButton } from './styles';

interface Props {
  readiness: Readiness | null;
  /** Opens the part of the editor where an item is fixed; a lesson id opens that lesson's tools. */
  onFix: (tab: EditorTab, lessonId?: string) => void;
}

const TAB_OF: Record<ReadinessItem['area'], EditorTab | null> = {
  details: 'details',
  curriculum: 'curriculum',
  pricing: 'pricing',
  account: null,
};

/** The publish checklist from GET /api/courses/:id/readiness, the same rules publishing enforces. */
export default function PublishPanel({ readiness, onFix }: Props) {
  const t = useTranslations('courseEditor.publish');
  if (!readiness) return <section style={panel}><p role="status" style={hint}>{t('loading')}</p></section>;

  const required = readiness.items.filter((i) => i.required);
  const advice = readiness.items.filter((i) => !i.required);
  const left = required.filter((i) => !i.ok).length;

  const row = (item: ReadinessItem) => {
    const tab = TAB_OF[item.area];
    const Icon = item.ok ? CheckCircle2 : item.required ? Circle : AlertTriangle;
    return (
      <li key={item.key} style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start', padding: '0.6rem 0', borderBottom: '1px solid var(--card-border)' }}>
        <Icon size={18} aria-hidden="true" color={item.ok ? '#047857' : item.required ? '#b91c1c' : '#b45309'} style={{ flexShrink: 0, marginTop: 2 }} />
        <div style={{ flex: 1 }}>
          <span style={{ color: 'var(--text-primary)', fontWeight: item.ok ? 500 : 600 }}>
            <span className="sr-only">{item.ok ? t('done') : item.required ? t('toDo') : t('suggested')} </span>
            {t(`items.${item.key}`)}
          </span>
          {!item.ok && item.lessons && item.lessons.length > 0 && (
            <ul style={{ margin: '0.35rem 0 0', paddingInlineStart: '1.1rem', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
              {item.lessons.map((l) => (
                <li key={l.lesson_id}>
                  <button type="button" onClick={() => onFix('curriculum', l.lesson_id)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--accent-text, #0c3b2e)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>
                    {l.needs ? t('lessonNeeds', { title: l.title, needs: l.needs }) : l.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!item.ok && item.sections && item.sections.length > 0 && (
            <p style={{ ...hint, marginTop: '0.25rem' }}>{item.sections.map((s) => s.title).join(', ')}</p>
          )}
        </div>
        {!item.ok && tab && !(item.lessons && item.lessons.length > 0) && (
          <button type="button" style={smallButton} onClick={() => onFix(tab)} aria-label={t('fixLabel', { item: t(`items.${item.key}`) })}>
            {t('fix')}
          </button>
        )}
        {!item.ok && item.key === 'instructorApproved' && (
          <a href="/settings/instructor" style={{ ...smallButton, textDecoration: 'none' }}>{t('openProfile')}</a>
        )}
      </li>
    );
  };

  return (
    <section style={panel} aria-labelledby="publish-heading">
      <h2 id="publish-heading" style={panelTitle}>{t('heading')}</h2>
      <p role="status" style={{ margin: 0, color: 'var(--text-primary)', fontWeight: 600 }}>
        {readiness.status === 'published'
          ? t('isLive')
          : readiness.canPublish
            ? t('ready')
            : t('left', { count: left })}
      </p>
      <div>
        <h3 style={{ fontSize: '1rem', margin: '0 0 0.25rem', color: 'var(--text-primary)' }}>{t('requiredHeading')}</h3>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{required.map(row)}</ul>
      </div>
      <div>
        <h3 style={{ fontSize: '1rem', margin: '0 0 0.25rem', color: 'var(--text-primary)' }}>{t('adviceHeading')}</h3>
        <p style={{ ...hint, marginTop: 0 }}>{t('adviceIntro')}</p>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{advice.map(row)}</ul>
      </div>
    </section>
  );
}
