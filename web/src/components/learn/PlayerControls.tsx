'use client';

// Playback speed and keyboard shortcuts for uploaded lesson videos (checklist part 18).

import React, { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
const SPEED_KEY = 'axm:playbackRate';

export function savedSpeed(): number {
  if (typeof window === 'undefined') return 1;
  const v = Number(localStorage.getItem(SPEED_KEY));
  return (SPEEDS as readonly number[]).includes(v) ? v : 1;
}

export function saveSpeed(v: number) {
  try { localStorage.setItem(SPEED_KEY, String(v)); } catch { /* private mode */ }
}

export function SpeedSelect({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const t = useTranslations('learn.player');
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.75rem', color: 'var(--text-secondary)', flexShrink: 0 }}>
      <span className="sr-only">{t('speed')}</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        title={t('speed')}
        style={{
          background: 'var(--surface-2, rgba(255,255,255,0.05))', color: 'var(--text-primary)',
          border: '1px solid var(--border)', borderRadius: 6, padding: '0.2rem 0.3rem', fontSize: '0.75rem',
        }}
      >
        {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
      </select>
    </label>
  );
}

/** Ignore keys typed into a field or sent with a modifier. */
function typing(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return el.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/** Keys that act anywhere on the page apart from fields; arrows only when nothing else wants them. */
export function usePlayerShortcuts(opts: {
  video: React.RefObject<HTMLVideoElement | null>;
  enabled: boolean;
  onNext?: () => void;
  onPrevious?: () => void;
  onSpeed: (delta: 1 | -1) => void;
  onHelp: () => void;
}) {
  const latest = useRef(opts);
  useEffect(() => { latest.current = opts; });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      const o = latest.current;
      const v = o.video.current;
      const target = e.target as HTMLElement | null;
      // Arrow keys and space belong to whatever control has focus, except the video itself
      const free = !target || target === document.body || target === v;
      if (e.shiftKey && (e.key === 'N' || e.key === 'n')) { o.onNext?.(); e.preventDefault(); return; }
      if (e.shiftKey && (e.key === 'P' || e.key === 'p')) { o.onPrevious?.(); e.preventDefault(); return; }
      if (e.key === '?') { o.onHelp(); e.preventDefault(); return; }
      if (!o.enabled || !v) return;
      const seek = (s: number) => { v.currentTime = Math.max(0, Math.min((v.duration || Infinity), v.currentTime + s)); };
      switch (e.key) {
        case 'k': case 'K':
          if (v.paused) void v.play(); else v.pause();
          break;
        case ' ':
          if (!free) return;
          if (v.paused) void v.play(); else v.pause();
          break;
        case 'j': case 'J': seek(-10); break;
        case 'l': case 'L': seek(10); break;
        case 'ArrowLeft': if (!free) return; seek(document.documentElement.dir === 'rtl' ? 5 : -5); break;
        case 'ArrowRight': if (!free) return; seek(document.documentElement.dir === 'rtl' ? -5 : 5); break;
        case 'm': case 'M': v.muted = !v.muted; break;
        case 'f': case 'F':
          if (document.fullscreenElement) void document.exitFullscreen();
          else void v.requestFullscreen?.();
          break;
        case 'c': case 'C': {
          const tracks = Array.from(v.textTracks);
          const on = tracks.find((tr) => tr.mode === 'showing');
          tracks.forEach((tr) => { tr.mode = 'disabled'; });
          if (!on && tracks[0]) tracks[0].mode = 'showing';
          break;
        }
        case '<': case ',': o.onSpeed(-1); break;
        case '>': case '.': o.onSpeed(1); break;
        default: return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

const SHORTCUTS: [string, string][] = [
  ['K', 'playPause'], ['J', 'back10'], ['L', 'forward10'], ['← →', 'seek5'],
  ['M', 'mute'], ['F', 'fullscreen'], ['C', 'captions'], ['< >', 'speedKeys'],
  ['Shift N', 'next'], ['Shift P', 'previous'], ['?', 'help'],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations('learn.player');
  const closeRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    opener.current = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [onClose]);
  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'var(--overlay-2, rgba(0,0,0,0.6))', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="player-shortcuts-title"
        onClick={(e) => e.stopPropagation()}
        style={{ background: 'var(--surface-1)', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: 12, padding: '1.25rem', width: 'min(420px, 100%)', maxHeight: '90vh', overflowY: 'auto' }}
      >
        <h2 id="player-shortcuts-title" style={{ fontSize: '1rem', fontWeight: 700, margin: '0 0 0.75rem' }}>{t('shortcutsTitle')}</h2>
        <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '0.4rem 1rem', margin: 0, fontSize: '0.85rem' }}>
          {SHORTCUTS.map(([keys, label]) => (
            <React.Fragment key={label}>
              <dt><kbd style={{ fontFamily: 'inherit', fontWeight: 700, border: '1px solid var(--border)', borderRadius: 4, padding: '0 0.35rem' }}>{keys}</kbd></dt>
              <dd style={{ margin: 0, color: 'var(--text-secondary)' }}>{t(`keys.${label}`)}</dd>
            </React.Fragment>
          ))}
        </dl>
        <button ref={closeRef} type="button" className="btn-secondary" onClick={onClose} style={{ marginTop: '1rem' }}>{t('close')}</button>
      </div>
    </div>
  );
}
