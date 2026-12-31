'use client';

import React, { useId, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { authFetch } from '@/lib/auth';
import type {
  Board,
  InstructorStanding,
  LearnerStanding,
  Preferences,
  Visibility,
} from './leaderboard-types';

const card: React.CSSProperties = {
  background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 20, padding: '1.25rem',
};
const h2: React.CSSProperties = { margin: '0 0 0.75rem', fontSize: '1.05rem', fontWeight: 800 };
const muted: React.CSSProperties = { color: 'var(--text-secondary)', margin: 0, lineHeight: 1.55 };

function BigNumber({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ fontSize: '1.6rem', fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
    </div>
  );
}

export function MyStandingCard({
  board,
  learner,
  instructor,
  isInstructor,
  learnerCap,
}: {
  board: Board;
  learner: LearnerStanding | null;
  instructor: InstructorStanding | null;
  isInstructor: boolean;
  learnerCap: number;
}) {
  const t = useTranslations('pages.leaderboard');
  const format = useFormatter();

  if (board === 'instructors') {
    // Only people who teach have a teaching position
    if (!isInstructor || !instructor) return null;
    const b = instructor.breakdown;
    const statusText = (() => {
      switch (instructor.status) {
        case 'ranked': return t('statusRanked', { rank: instructor.rank ?? 0, total: instructor.total_ranked });
        case 'hidden': return t('statusHidden', { rank: instructor.rank ?? 0 });
        case 'excluded': return t('statusExcluded');
        case 'not_approved': return t('statusNotApproved');
        default: return t('statusNoPoints');
      }
    })();
    const rows: [string, number][] = [
      [t('bdLessons'), b.lessons_completed],
      [t('bdQuizzes'), b.quiz_first_passes],
      [t('bdCourses'), b.course_completions],
      [t('bdSessions'), b.sessions_delivered],
      [t('bdAnswers'), b.questions_answered],
      [t('bdFlagged'), b.flagged_sessions],
      [t('bdLearners'), b.learners],
    ];
    return (
      <section style={card} aria-labelledby="my-teaching-title">
        <h2 id="my-teaching-title" style={h2}>{t('myTeachingTitle')}</h2>
        <div style={{ display: 'flex', gap: '2rem', marginBottom: '0.75rem' }}>
          <BigNumber label={t('colRank')} value={instructor.rank ? `#${format.number(instructor.rank)}` : '—'} />
          <BigNumber label={t('myScore')} value={format.number(instructor.score)} />
        </div>
        <p style={muted}>{statusText}</p>
        {instructor.points_to_next_rank !== null && (
          <p style={{ ...muted, marginTop: 4 }}>{t('toNextRank', { points: format.number(instructor.points_to_next_rank) })}</p>
        )}
        <h3 style={{ fontSize: '0.92rem', fontWeight: 800, margin: '1rem 0 0.5rem' }}>{t('breakdownTitle')}</h3>
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '1fr auto', rowGap: 6, columnGap: 12, fontSize: '0.9rem' }}>
          {rows.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt style={{ color: 'var(--text-secondary)' }}>{label}</dt>
              <dd style={{ margin: 0, fontWeight: 700, textAlign: 'end', fontVariantNumeric: 'tabular-nums' }}>{format.number(value)}</dd>
            </React.Fragment>
          ))}
        </dl>
        {b.learners_at_cap > 0 && (
          <p style={{ ...muted, marginTop: 10, fontSize: '0.86rem' }}>{t('bdCapped', { count: b.learners_at_cap, cap: learnerCap })}</p>
        )}
        <p style={{ ...muted, marginTop: 10, fontSize: '0.86rem' }}>
          {t('bdQuality', {
            factor: format.number(b.quality_factor, { maximumFractionDigits: 2 }),
            rating: format.number(b.rating, { maximumFractionDigits: 2 }),
          })}
        </p>
      </section>
    );
  }

  if (!learner) return null;
  const statusText = (() => {
    switch (learner.status) {
      case 'ranked': return t('statusRanked', { rank: learner.rank ?? 0, total: learner.total_ranked });
      case 'hidden': return t('statusHidden', { rank: learner.rank ?? 0 });
      case 'verify_email': return t('statusVerifyEmail');
      case 'excluded': return t('statusExcluded');
      case 'staff': return t('statusStaff');
      default: return t('statusNoXp');
    }
  })();
  return (
    <section style={card} aria-labelledby="my-position-title">
      <h2 id="my-position-title" style={h2}>{t('myPositionTitle')}</h2>
      <div style={{ display: 'flex', gap: '2rem', marginBottom: '0.75rem' }}>
        <BigNumber label={t('colRank')} value={learner.rank ? `#${format.number(learner.rank)}` : '—'} />
        <BigNumber label={t('myXp')} value={format.number(learner.xp)} />
      </div>
      <p style={muted}>{statusText}</p>
      {learner.xp_to_next_rank !== null && (
        <p style={{ ...muted, marginTop: 4 }}>{t('toNextRank', { points: format.number(learner.xp_to_next_rank) })}</p>
      )}
    </section>
  );
}

export function PrivacyPanel({ prefs, onSaved }: { prefs: Preferences; onSaved: (p: Preferences) => void }) {
  const t = useTranslations('pages.leaderboard');
  const groupId = useId();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (body: Partial<Pick<Preferences, 'learner_visibility' | 'instructor_visible'>>) => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await authFetch('/api/leaderboards/preferences', { method: 'PUT', body: JSON.stringify(body) });
      if (!res.ok) throw new Error(String(res.status));
      onSaved((await res.json()) as Preferences);
      setMessage({ ok: true, text: t('saved') });
    } catch {
      setMessage({ ok: false, text: t('saveFailed') });
    } finally {
      setSaving(false);
    }
  };

  const options: { value: Visibility; label: string; hint: string }[] = [
    { value: 'public', label: t('visPublic'), hint: t('visPublicHint') },
    { value: 'anonymous', label: t('visAnonymous'), hint: t('visAnonymousHint') },
    { value: 'hidden', label: t('visHidden'), hint: t('visHiddenHint') },
  ];

  return (
    <section style={card} aria-labelledby={`${groupId}-title`}>
      <h2 id={`${groupId}-title`} style={h2}>{t('privacyTitle')}</h2>
      <fieldset style={{ border: 'none', padding: 0, margin: 0 }} disabled={saving}>
        <legend style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: 8 }}>{t('privacyLearnerLabel')}</legend>
        <div style={{ display: 'grid', gap: 8 }}>
          {options.map((o) => {
            const blocked = o.value === 'public' && prefs.minor_limited;
            const checked = prefs.effective_learner_visibility === o.value;
            return (
              <label
                key={o.value}
                style={{
                  display: 'flex', gap: 10, alignItems: 'flex-start', padding: '0.6rem 0.75rem', borderRadius: 12,
                  border: `1px solid ${checked ? 'var(--pine-deep)' : 'var(--card-border)'}`,
                  cursor: blocked ? 'not-allowed' : 'pointer', opacity: blocked ? 0.6 : 1,
                }}
              >
                <input
                  type="radio"
                  name={`${groupId}-visibility`}
                  value={o.value}
                  checked={checked}
                  disabled={blocked}
                  onChange={() => save({ learner_visibility: o.value })}
                  style={{ marginTop: 3 }}
                />
                <span>
                  <span style={{ display: 'block', fontWeight: 700 }}>{o.label}</span>
                  <span style={{ display: 'block', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{o.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
        {prefs.minor_limited && <p style={{ ...muted, marginTop: 8, fontSize: '0.86rem' }}>{t('minorNote')}</p>}

        {prefs.is_instructor && (
          <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14, fontWeight: 700 }}>
            <input
              type="checkbox"
              checked={prefs.instructor_visible}
              onChange={(e) => save({ instructor_visible: e.target.checked })}
            />
            {t('instructorVisibleLabel')}
          </label>
        )}
      </fieldset>
      {prefs.excluded && <p style={{ ...muted, marginTop: 10 }}>{t('statusExcluded')}</p>}
      <p role="status" aria-live="polite" style={{ margin: message ? '10px 0 0' : 0, fontSize: '0.86rem', color: message?.ok === false ? 'var(--error)' : 'var(--text-secondary)' }}>
        {message?.text}
      </p>
    </section>
  );
}
