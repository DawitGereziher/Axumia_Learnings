'use client';

import React, { useEffect, useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { activeCue, loadCues, loadTranscript, trackDisplayName, type Cue, type TextTrackSummary } from './textTracks';

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/**
 * The lesson's words as text (WCAG 1.2.1, 1.2.3). A transcript file is shown as written; otherwise
 * the captions become a transcript whose lines jump the player to that moment.
 */
export default function TranscriptPanel({
  lessonId,
  tracks,
  time,
  onSeek,
}: {
  lessonId: string;
  tracks: TextTrackSummary[];
  time?: number;
  onSeek?: (seconds: number) => void;
}) {
  const t = useTranslations('media');
  const locale = useLocale();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const transcripts = tracks.filter((x) => x.kind === 'transcript');
  const captions = tracks.filter((x) => x.kind === 'captions' || x.kind === 'subtitles');
  const options = transcripts.length ? transcripts : captions;
  const [choice, setChoice] = useState<string | null>(null);
  const selected = options.find((x) => x.id === choice) ?? options.find((x) => x.language.split('-')[0] === locale) ?? options.find((x) => x.is_default) ?? options[0];
  const [content, setContent] = useState<{ id: string; text?: string; cues?: Cue[] } | null>(null);

  const selectedId = selected?.id;
  const selectedIsTranscript = selected?.kind === 'transcript';
  useEffect(() => {
    if (!open || !selectedId) return;
    let cancelled = false;
    const load = selectedIsTranscript
      ? loadTranscript(lessonId, selectedId).then((text) => ({ id: selectedId, text }))
      : loadCues(lessonId, selectedId).then((cues) => ({ id: selectedId, cues }));
    load.then((c) => { if (!cancelled) setContent(c); }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, lessonId, selectedId, selectedIsTranscript]);

  if (!options.length) return null;
  const ready = content && content.id === selected?.id ? content : null;
  const current = ready?.cues && typeof time === 'number' ? activeCue(ready.cues, time) : null;

  return (
    <section style={{ marginTop: '1rem', border: '1px solid var(--card-border)', borderRadius: 12, background: 'var(--card-bg)' }}>
      <h2 style={{ margin: 0, fontSize: '1rem' }}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          style={{ width: '100%', textAlign: 'start', background: 'none', border: 'none', padding: '0.85rem 1rem', fontWeight: 700, color: 'var(--text-primary)', cursor: 'pointer' }}
        >
          {t('transcript')}
        </button>
      </h2>
      <div id={panelId} hidden={!open} style={{ padding: '0 1rem 1rem' }}>
        {options.length > 1 && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', marginBottom: '0.75rem' }}>
            {t('language')}
            <select value={selected?.id} onChange={(e) => setChoice(e.target.value)} className="input-field" style={{ width: 'auto', padding: '0.3rem 0.5rem' }}>
              {options.map((x) => <option key={x.id} value={x.id}>{trackDisplayName(x, locale)}</option>)}
            </select>
          </label>
        )}
        {!ready ? (
          <p style={{ color: 'var(--text-muted)' }}>{t('loading')}</p>
        ) : ready.text !== undefined ? (
          <div lang={selected?.language} style={{ whiteSpace: 'pre-line', lineHeight: 1.7, maxHeight: 360, overflowY: 'auto', color: 'var(--text-secondary)' }}>{ready.text}</div>
        ) : (
          <ol lang={selected?.language} style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 360, overflowY: 'auto' }}>
            {ready.cues?.map((c, i) => (
              <li key={i} style={{ display: 'flex', gap: '0.75rem', padding: '0.25rem 0' }}>
                {onSeek ? (
                  <button
                    type="button"
                    onClick={() => onSeek(c.start)}
                    aria-label={t('jumpTo', { time: clock(c.start) })}
                    style={{ background: 'none', border: 'none', color: 'var(--accent-text)', cursor: 'pointer', fontVariantNumeric: 'tabular-nums', padding: 0, flexShrink: 0 }}
                  >
                    {clock(c.start)}
                  </button>
                ) : (
                  <span style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{clock(c.start)}</span>
                )}
                <span aria-current={current === c ? 'true' : undefined} style={{ color: current === c ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: current === c ? 700 : 400 }}>
                  {c.text}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
