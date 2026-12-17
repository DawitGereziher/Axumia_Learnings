'use client';

import React, { useEffect, useState } from 'react';
import { authFetch } from '@/lib/auth';

interface Launch {
  url: string;
  kind: 'scorm12' | 'scorm2004' | 'cmi5';
  title: string;
  ownWindow: boolean;
  completion: string | null;
  success: string | null;
  frameOrigin: string;
}

/**
 * Plays a SCORM 1.2, SCORM 2004 or cmi5 lesson. The package runs on the separate content origin
 * (CONTENT_ORIGIN), never on the app's own, so its scripts can't reach the learner's session.
 * The SCORM run-time tells this page when it saved; cmi5 content reports straight to the server,
 * so progress is also re-read when the learner comes back to the page.
 */
export default function PackagePlayer({
  lessonId,
  onProgress,
}: {
  lessonId: string;
  onProgress: () => void;
}) {
  const [launch, setLaunch] = useState<Launch | null>(null);
  const [error, setError] = useState('');
  const [opened, setOpened] = useState(false);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    authFetch(`/api/lessons/${lessonId}/package/launch`, { method: 'POST' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.message || 'This lesson could not be started.');
        if (!cancelled) setLaunch(body as Launch);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'This lesson could not be started.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId, attempt]);

  const retry = () => {
    setError('');
    setLaunch(null);
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    if (!launch) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== launch.frameOrigin) return;
      if ((event.data as { type?: string })?.type === 'axumia:package') onProgress();
    };
    const onFocus = () => onProgress();
    window.addEventListener('message', onMessage);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('focus', onFocus);
      onProgress();
    };
  }, [launch, onProgress]);

  const box: React.CSSProperties = {
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '1rem',
    background: '#0f172a',
    color: '#e2e8f0',
    textAlign: 'center',
    padding: '1.5rem',
  };
  const button: React.CSSProperties = {
    background: '#22c55e',
    color: '#04130a',
    border: 'none',
    borderRadius: 8,
    padding: '0.6rem 1.1rem',
    fontWeight: 700,
    cursor: 'pointer',
  };

  if (error) {
    return (
      <div style={box} role="alert">
        <p style={{ margin: 0 }}>{error}</p>
        <button type="button" style={button} onClick={retry}>
          Try again
        </button>
      </div>
    );
  }
  if (!launch) {
    return (
      <div style={box}>
        <div className="learn-spinner" />
      </div>
    );
  }
  if (launch.ownWindow) {
    return (
      <div style={box}>
        <p style={{ margin: 0, maxWidth: 420 }}>
          {opened
            ? 'The lesson is open in another window. Your progress is saved there and shows here when you come back.'
            : 'This lesson opens in its own window.'}
        </p>
        <button
          type="button"
          style={button}
          onClick={() => {
            window.open(launch.url, '_blank', 'noopener');
            setOpened(true);
          }}
        >
          {opened ? 'Open again' : 'Open the lesson'}
        </button>
      </div>
    );
  }
  return (
    <iframe
      key={launch.url}
      src={launch.url}
      title={launch.title}
      style={{ width: '100%', height: '100%', border: 'none', background: '#fff' }}
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
      allow="fullscreen; autoplay"
      referrerPolicy="no-referrer"
    />
  );
}
