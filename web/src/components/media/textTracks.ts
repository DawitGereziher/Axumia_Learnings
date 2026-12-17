'use client';

import { useEffect, useState } from 'react';
import { authFetch } from '@/lib/auth';

/** A caption, subtitle, audio-description or transcript file attached to a lesson (phase 6, X-01). */
export interface TextTrackSummary {
  id: string;
  kind: 'captions' | 'subtitles' | 'descriptions' | 'transcript';
  language: string;
  label: string | null;
  is_default: boolean;
  cue_count: number;
}

export interface Cue {
  start: number;
  end: number;
  text: string;
}

const base = (lessonId: string) => `/api/courses/lessons/${encodeURIComponent(lessonId)}/tracks`;

/** Lists the text tracks a reader may see for a lesson. A failed read leaves the list empty. */
export function useLessonTracks(lessonId: string | null | undefined): TextTrackSummary[] {
  const [state, setState] = useState<{ lessonId: string | null; tracks: TextTrackSummary[] }>({ lessonId: null, tracks: [] });
  useEffect(() => {
    if (!lessonId) return;
    let cancelled = false;
    authFetch(base(lessonId))
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled) setState({ lessonId, tracks: Array.isArray(data) ? data : [] });
      })
      .catch(() => {
        if (!cancelled) setState({ lessonId, tracks: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);
  return state.lessonId === lessonId ? state.tracks : [];
}

/** Timed cues of one track, already reduced to plain text by the server. */
export async function loadCues(lessonId: string, trackId: string): Promise<Cue[]> {
  const res = await authFetch(`${base(lessonId)}/${encodeURIComponent(trackId)}`);
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data?.cues) ? data.cues : [];
}

/** The text of a transcript track. */
export async function loadTranscript(lessonId: string, trackId: string): Promise<string> {
  const res = await authFetch(`${base(lessonId)}/${encodeURIComponent(trackId)}`);
  if (!res.ok) return '';
  const data = await res.json();
  return typeof data?.text === 'string' ? data.text : '';
}

export interface CaptionSource {
  id: string;
  kind: 'captions' | 'subtitles' | 'descriptions';
  srcLang: string;
  label: string;
  src: string;
  isDefault: boolean;
}

/**
 * WebVTT files for a native <video> or <audio>. They are fetched with the reader's session and
 * handed to the player as same-origin blob URLs, so the media itself needs no CORS change.
 */
export function useCaptionSources(lessonId: string | null | undefined, tracks: TextTrackSummary[], labelFor: (t: TextTrackSummary) => string): CaptionSource[] {
  const [sources, setSources] = useState<CaptionSource[]>([]);
  const key = tracks.filter((t) => t.kind !== 'transcript').map((t) => t.id).join(',');
  useEffect(() => {
    if (!lessonId || !key) return;
    let cancelled = false;
    const urls: string[] = [];
    const wanted = tracks.filter((t) => t.kind !== 'transcript');
    Promise.all(
      wanted.map(async (t) => {
        const res = await authFetch(`${base(lessonId)}/${encodeURIComponent(t.id)}/vtt`);
        if (!res.ok) return null;
        const url = URL.createObjectURL(new Blob([await res.text()], { type: 'text/vtt' }));
        urls.push(url);
        return {
          id: t.id,
          kind: t.kind as CaptionSource['kind'],
          srcLang: t.language,
          label: labelFor(t),
          src: url,
          isDefault: t.is_default,
        } satisfies CaptionSource;
      }),
    )
      .then((list) => {
        if (!cancelled) setSources(list.filter((s): s is CaptionSource => !!s));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
      setSources([]);
    };
    // labelFor only formats names; the track ids decide what to load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId, key]);
  return sources;
}

/** The cue showing at a moment, if any. */
export function activeCue(cues: Cue[], time: number): Cue | null {
  for (const c of cues) {
    if (time >= c.start && time < c.end) return c;
  }
  return null;
}

/** "Amharic (captions)" style label in the reader's language, from the track's BCP 47 tag. */
export function trackDisplayName(track: TextTrackSummary, locale: string): string {
  if (track.label) return track.label;
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(track.language) ?? track.language;
  } catch {
    return track.language;
  }
}
