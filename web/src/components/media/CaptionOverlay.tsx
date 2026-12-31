'use client';

import React, { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { activeCue, loadCues, trackDisplayName, type Cue, type TextTrackSummary } from './textTracks';

/**
 * Captions drawn over a player that can't load our WebVTT itself (the YouTube embed). The reader
 * picks the language or turns them off; the choice is kept for the next lesson.
 */
export default function CaptionOverlay({ lessonId, tracks, time }: { lessonId: string; tracks: TextTrackSummary[]; time: number }) {
  const t = useTranslations('media');
  const locale = useLocale();
  const captionTracks = tracks.filter((x) => x.kind === 'captions' || x.kind === 'subtitles');
  const [choice, setChoice] = useState<string | null>(null);
  const [cues, setCues] = useState<{ id: string; cues: Cue[] } | null>(null);

  const preferred = (() => {
    if (choice !== null) return choice;
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('axumia_captions') : null;
    if (saved === 'off') return 'off';
    return (
      captionTracks.find((x) => x.language === saved)?.id ??
      captionTracks.find((x) => x.language.split('-')[0] === locale)?.id ??
      captionTracks.find((x) => x.is_default)?.id ??
      captionTracks[0]?.id ??
      'off'
    );
  })();

  useEffect(() => {
    if (preferred === 'off') return;
    let cancelled = false;
    loadCues(lessonId, preferred)
      .then((list) => {
        if (!cancelled) setCues({ id: preferred, cues: list });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [lessonId, preferred]);

  if (!captionTracks.length) return null;
  const current = preferred !== 'off' && cues?.id === preferred ? activeCue(cues.cues, time) : null;

  const pick = (value: string) => {
    setChoice(value);
    const lang = captionTracks.find((x) => x.id === value)?.language;
    window.localStorage.setItem('axumia_captions', value === 'off' ? 'off' : lang ?? '');
  };

  return (
    <>
      <div
        aria-hidden="true"
        style={{
          position: 'absolute', insetInline: '5%', bottom: '12%', textAlign: 'center',
          pointerEvents: 'none', zIndex: 4,
        }}
      >
        {current && (
          <span style={{
            display: 'inline-block', background: 'rgba(0,0,0,0.8)', color: '#fff',
            padding: '0.2em 0.5em', borderRadius: 4, fontSize: 'clamp(0.95rem, 2.2vw, 1.35rem)',
            lineHeight: 1.4, whiteSpace: 'pre-line',
          }}>
            {current.text}
          </span>
        )}
      </div>
      <label style={{ position: 'absolute', top: 8, insetInlineEnd: 8, zIndex: 5, display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: '#fff', background: 'rgba(0,0,0,0.65)', padding: '0.25rem 0.5rem', borderRadius: 6 }}>
        <span>{t('captions')}</span>
        <select
          value={preferred}
          onChange={(e) => pick(e.target.value)}
          style={{ background: 'transparent', color: '#fff', border: '1px solid rgba(255,255,255,0.4)', borderRadius: 4, fontSize: '0.78rem' }}
        >
          <option value="off" style={{ color: '#000' }}>{t('captionsOff')}</option>
          {captionTracks.map((x) => (
            <option key={x.id} value={x.id} style={{ color: '#000' }}>{trackDisplayName(x, locale)}</option>
          ))}
        </select>
      </label>
    </>
  );
}
