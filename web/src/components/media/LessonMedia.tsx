'use client';

import React, { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import ProtectedYouTubePlayer from '@/components/ProtectedYouTubePlayer';
import CaptionOverlay from './CaptionOverlay';
import EmbeddedContent from './EmbeddedContent';
import TranscriptPanel from './TranscriptPanel';
import { trackDisplayName, useCaptionSources, useLessonTracks, type CaptionSource } from './textTracks';

/** Picks the caption track that starts on: the reader's language, then the author's default. */
export function defaultCaption(sources: CaptionSource[], locale: string): string | undefined {
  const own = sources.find((s) => s.kind !== 'descriptions' && s.srcLang.split('-')[0] === locale);
  return (own ?? sources.find((s) => s.isDefault && s.kind !== 'descriptions'))?.id;
}

/**
 * A lesson's video or audio with its captions and transcript. Uploaded media get native <track>
 * captions (they work in full screen and follow the reader's caption settings); YouTube gets an
 * overlay; every kind gets a transcript panel when the lesson has one.
 */
export default function LessonMedia({
  lessonId,
  url,
  contentType,
  title,
  autoPlay = false,
  height = 500,
}: {
  lessonId: string;
  url: string;
  contentType: string;
  title: string;
  autoPlay?: boolean;
  height?: number;
}) {
  const t = useTranslations('media');
  const locale = useLocale();
  const tracks = useLessonTracks(lessonId);
  const sources = useCaptionSources(lessonId, tracks, (x) => trackDisplayName(x, locale));
  const startOn = defaultCaption(sources, locale);
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [time, setTime] = useState(0);

  let player: React.ReactNode;
  if (contentType === 'youtube') {
    player = (
      <div style={{ position: 'relative' }}>
        <ProtectedYouTubePlayer videoUrl={url} title={title} autoplay={autoPlay} style={{ height }} onTimeUpdate={setTime} />
        <CaptionOverlay lessonId={lessonId} tracks={tracks} time={time} />
      </div>
    );
  } else if (contentType === 'embedded') {
    player = <EmbeddedContent code={url} title={title} height={height} />;
  } else {
    const Tag = contentType === 'audio' ? 'audio' : 'video';
    player = (
      <Tag
        ref={mediaRef}
        src={url}
        controls
        autoPlay={autoPlay}
        preload="metadata"
        aria-label={title}
        onTimeUpdate={(e) => setTime((e.currentTarget as HTMLMediaElement).currentTime)}
        style={{ width: '100%', maxHeight: height, display: 'block', background: '#000' }}
      >
        {sources.map((s) => (
          <track key={s.id} kind={s.kind} srcLang={s.srcLang} label={s.label} src={s.src} default={s.id === startOn} />
        ))}
        {t('mediaUnsupported')}
      </Tag>
    );
  }

  return (
    <div>
      {player}
      <div style={{ padding: '0 1rem 1rem' }}>
        <TranscriptPanel
          lessonId={lessonId}
          tracks={tracks}
          time={time}
          onSeek={contentType === 'youtube' || contentType === 'embedded' ? undefined : (s) => {
            const el = mediaRef.current;
            if (el) { el.currentTime = s; el.focus(); }
          }}
        />
      </div>
    </div>
  );
}
