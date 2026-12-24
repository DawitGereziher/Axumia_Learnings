'use client';

import React from 'react';
import Link from 'next/link';
import { Flame, Star } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { InstructorEntry, LearnerEntry } from './leaderboard-types';

const MEDALS = ['🥇', '🥈', '🥉'];

export const fullUrl = (url?: string | null) => {
  if (!url) return null;
  if (url.startsWith('http') || url.startsWith('blob:')) return url;
  const domain = process.env.NEXT_PUBLIC_R2_PUBLIC_DOMAIN || 'https://pub-690cc2b08ff243269c59174e79778c39.r2.dev';
  return `${domain.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;
};

export function Avatar({ src, label, size = 40 }: { src: string | null; label: string; size?: number }) {
  const url = fullUrl(src);
  const common: React.CSSProperties = { width: size, height: size, borderRadius: '50%', flexShrink: 0 };
  if (url) {
    // Decorative: the name is next to it
    return <img src={url} alt="" style={{ ...common, objectFit: 'cover', border: '2px solid var(--card-border)' }} />;
  }
  return (
    <span
      aria-hidden="true"
      style={{
        ...common,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--pine-deep)', color: '#fde047', fontWeight: 800, fontSize: size * 0.4,
      }}
    >
      {label.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

function RankCell({ rank }: { rank: number }) {
  const t = useTranslations('pages.leaderboard');
  return (
    <span aria-label={t('rankN', { rank })} style={{ fontWeight: 800, fontSize: rank <= 3 ? '1.25rem' : '0.95rem', color: 'var(--text-secondary)' }}>
      {rank <= 3 ? MEDALS[rank - 1] : `#${rank}`}
    </span>
  );
}

const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: '0.92rem' };
const thStyle: React.CSSProperties = {
  textAlign: 'start', padding: '0.85rem 1rem', fontSize: '0.75rem', fontWeight: 800, letterSpacing: '0.05em',
  textTransform: 'uppercase', color: 'var(--text-secondary)', background: 'var(--bg-secondary)',
  borderBottom: '1px solid var(--card-border)', whiteSpace: 'nowrap',
};
const tdStyle: React.CSSProperties = { padding: '0.8rem 1rem', borderBottom: '1px solid var(--card-border)', verticalAlign: 'middle' };
const numStyle: React.CSSProperties = { ...tdStyle, textAlign: 'end', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };

function rowStyle(isMe: boolean): React.CSSProperties {
  return isMe ? { background: 'rgba(21, 128, 90, 0.08)', boxShadow: 'inset 4px 0 0 var(--pine-deep)' } : {};
}

function YouTag() {
  const t = useTranslations('pages.leaderboard');
  return (
    <span style={{ marginInlineStart: 8, fontSize: '0.72rem', fontWeight: 800, color: '#fff', background: 'var(--pine-deep)', borderRadius: 999, padding: '0.1rem 0.5rem' }}>
      {t('you')}
    </span>
  );
}

export function LearnerTable({ entries, caption }: { entries: LearnerEntry[]; caption: string }) {
  const t = useTranslations('pages.leaderboard');
  const format = useFormatter();
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={tableStyle}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" style={thStyle}>{t('colRank')}</th>
            <th scope="col" style={thStyle}>{t('colLearner')}</th>
            <th scope="col" style={thStyle}>{t('colLevel')}</th>
            <th scope="col" style={{ ...thStyle, textAlign: 'end' }}>{t('colStreak')}</th>
            <th scope="col" style={{ ...thStyle, textAlign: 'end' }}>{t('colXp')}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e, i) => {
            const name = e.anonymous || !e.name ? t('anonymousLearner') : e.name;
            return (
              <tr key={`${e.rank}-${i}`} style={rowStyle(e.is_me)}>
                <td style={tdStyle}><RankCell rank={e.rank} /></td>
                <th scope="row" style={{ ...tdStyle, textAlign: 'start', fontWeight: 700, color: 'var(--text-primary)' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.7rem' }}>
                    <Avatar src={e.avatar} label={e.anonymous ? '?' : name} />
                    <span style={{ fontStyle: e.anonymous ? 'italic' : 'normal' }}>{name}</span>
                    {e.is_me && <YouTag />}
                  </span>
                </th>
                <td style={{ ...tdStyle, color: 'var(--text-secondary)' }}>{t('levelN', { level: e.level })}</td>
                <td style={numStyle}>
                  {e.current_streak > 0 ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--text-primary)', fontWeight: 700 }}>
                      <Flame size={14} aria-hidden="true" color="#c2410c" /> {t('streakDays', { days: e.current_streak })}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-secondary)' }}>—</span>
                  )}
                </td>
                <td style={{ ...numStyle, fontWeight: 900, color: 'var(--text-primary)' }}>{format.number(e.xp)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function InstructorTable({ entries, caption }: { entries: InstructorEntry[]; caption: string }) {
  const t = useTranslations('pages.leaderboard');
  const format = useFormatter();
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={tableStyle}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" style={thStyle}>{t('colRank')}</th>
            <th scope="col" style={thStyle}>{t('colInstructor')}</th>
            <th scope="col" style={thStyle}>{t('colRating')}</th>
            <th scope="col" style={{ ...thStyle, textAlign: 'end' }}>{t('colLearners')}</th>
            <th scope="col" style={{ ...thStyle, textAlign: 'end' }}>{t('colCompletions')}</th>
            <th scope="col" style={{ ...thStyle, textAlign: 'end' }}>{t('colSessions')}</th>
            <th scope="col" style={{ ...thStyle, textAlign: 'end' }}>{t('colScore')}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.instructor_id} style={rowStyle(e.is_me)}>
              <td style={tdStyle}><RankCell rank={e.rank} /></td>
              <th scope="row" style={{ ...tdStyle, textAlign: 'start' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.7rem' }}>
                  <Avatar src={e.avatar} label={e.name} />
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span>
                      <Link
                        href={`/instructors/${e.instructor_id}`}
                        aria-label={t('viewProfile', { name: e.name })}
                        style={{ fontWeight: 700, color: 'var(--text-primary)', textDecoration: 'underline', textUnderlineOffset: 3 }}
                      >
                        {e.name}
                      </Link>
                      {e.is_me && <YouTag />}
                    </span>
                    {e.headline && (
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 400, maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {e.headline}
                      </span>
                    )}
                  </span>
                </span>
              </th>
              <td style={{ ...tdStyle, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                {e.average_rating !== null ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Star size={14} aria-hidden="true" color="#a16207" fill="#a16207" />
                    {t('ratingValue', { rating: format.number(e.average_rating, { maximumFractionDigits: 1, minimumFractionDigits: 1 }), count: e.review_count })}
                  </span>
                ) : (
                  t('noRating')
                )}
              </td>
              <td style={numStyle}>{format.number(e.learners)}</td>
              <td style={numStyle}>{format.number(e.course_completions)}</td>
              <td style={numStyle}>{format.number(e.sessions_delivered)}</td>
              <td style={{ ...numStyle, fontWeight: 900, color: 'var(--text-primary)' }}>{format.number(e.score)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
