'use client';

import React from 'react';
import { useTranslations } from 'next-intl';

/**
 * An instructor's embed code is never inserted as HTML. Only the first iframe's https address is
 * kept and shown in our own frame, so the code can't add scripts, forms or markup to the page.
 * Which sites may be framed is still decided by the content security policy (frame-src).
 */
export function embedSource(code: string): string | null {
  if (typeof window === 'undefined' || !code) return null;
  try {
    const doc = new DOMParser().parseFromString(code, 'text/html');
    const raw = doc.querySelector('iframe')?.getAttribute('src') ?? (/^https:\/\//.test(code.trim()) ? code.trim() : null);
    if (!raw) return null;
    const url = new URL(raw, 'https://invalid.example');
    return url.protocol === 'https:' && url.hostname !== 'invalid.example' ? url.toString() : null;
  } catch {
    return null;
  }
}

export default function EmbeddedContent({ code, title, height = 500 }: { code: string; title: string; height?: number }) {
  const t = useTranslations('media');
  const src = embedSource(code);
  if (!src) {
    return <p role="alert" style={{ color: '#fca5a5', padding: '2rem', textAlign: 'center' }}>{t('embedUnavailable')}</p>;
  }
  return (
    <iframe
      src={src}
      title={title}
      height={height}
      allow="fullscreen; encrypted-media; picture-in-picture"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation"
      style={{ width: '100%', border: 'none', display: 'block' }}
    />
  );
}
