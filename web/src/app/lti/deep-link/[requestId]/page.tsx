'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { authFetch, isEmbedded } from '@/lib/auth';
import LtiShell, { Spinner, buttonStyle } from '@/components/lti/LtiShell';

interface Options {
  platform: string;
  acceptMultiple: boolean;
  courses: { id: string; title: string; lessons: { id: string; title: string; content_type: string }[] }[];
}

type Pick = { courseId: string; lessonId: string | null };
const keyOf = (p: Pick) => `${p.courseId}:${p.lessonId ?? ''}`;

/** The return address must be a web address; anything else is refused before posting. */
function safeReturnUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.toString();
    if (url.protocol === 'http:' && process.env.NODE_ENV !== 'production') return url.toString();
  } catch {
    /* refused below */
  }
  return null;
}

/**
 * Deep Linking content picker: an instructor in their LMS chooses Axumia courses or lessons, and the
 * signed answer is posted back to the LMS, which adds the links (and gradebook columns).
 */
export default function LtiDeepLinkPage({ params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = React.use(params);
  const { user, isLoading } = useAuth();
  const [options, setOptions] = useState<Options | null>(null);
  const [picked, setPicked] = useState<Pick[]>([]);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [post, setPost] = useState<{ url: string; jwt: string } | null>(null);

  useEffect(() => {
    if (isLoading) return;
    if (!user || !isEmbedded()) {
      window.location.replace('/lti/error?code=SESSION_ENDED');
      return;
    }
    authFetch(`/api/lti/deep-linking/${encodeURIComponent(requestId)}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.message || 'This selection is not available.');
        setOptions(body as Options);
      })
      .catch((err: Error) => setError(err.message));
  }, [isLoading, user, requestId]);

  useEffect(() => {
    if (post) formRef.current?.submit();
  }, [post]);

  function toggle(pick: Pick) {
    setPicked((current) => {
      const exists = current.some((p) => keyOf(p) === keyOf(pick));
      if (exists) return current.filter((p) => keyOf(p) !== keyOf(pick));
      return options?.acceptMultiple ? [...current, pick] : [pick];
    });
  }

  async function send() {
    setSending(true);
    setError('');
    try {
      const res = await authFetch(`/api/lti/deep-linking/${encodeURIComponent(requestId)}/response`, {
        method: 'POST',
        body: JSON.stringify({ picks: picked }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'The selection could not be sent.');
      const url = safeReturnUrl(body.returnUrl);
      if (!url || typeof body.jwt !== 'string') throw new Error('Your LMS gave an invalid return address.');
      setPost({ url, jwt: body.jwt });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The selection could not be sent.');
      setSending(false);
    }
  }

  if (post) {
    return (
      <LtiShell>
        <Spinner label="Adding to your course…" />
        <form ref={formRef} method="post" action={post.url} style={{ display: 'none' }}>
          <input type="hidden" name="JWT" value={post.jwt} />
        </form>
      </LtiShell>
    );
  }
  if (error && !options) {
    return (
      <LtiShell title="Choose content">
        <p role="alert" style={{ color: 'var(--error)' }}>{error}</p>
      </LtiShell>
    );
  }
  if (!options) {
    return (
      <LtiShell>
        <Spinner label="Loading courses…" />
      </LtiShell>
    );
  }

  return (
    <LtiShell title={`Add Axumia content to ${options.platform}`}>
      {options.courses.length === 0 ? (
        <p style={{ color: 'var(--text-secondary)' }}>
          Your institution has no Axumia courses yet. Ask your administrator to add them.
        </p>
      ) : (
        <>
          <p style={{ color: 'var(--text-secondary)', marginTop: 0 }}>
            {options.acceptMultiple
              ? 'Pick whole courses or single lessons.'
              : 'Pick one course or one lesson.'}
          </p>
          <div style={{ maxHeight: 360, overflowY: 'auto', marginBottom: 16 }}>
            {options.courses.map((course) => (
              <fieldset key={course.id} style={{ border: 'none', padding: 0, margin: '0 0 12px' }}>
                <label style={{ display: 'flex', gap: 8, fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    type={options.acceptMultiple ? 'checkbox' : 'radio'}
                    name="pick"
                    checked={picked.some((p) => keyOf(p) === keyOf({ courseId: course.id, lessonId: null }))}
                    onChange={() => toggle({ courseId: course.id, lessonId: null })}
                  />
                  {course.title} (whole course)
                </label>
                {course.lessons.map((lesson) => (
                  <label
                    key={lesson.id}
                    style={{ display: 'flex', gap: 8, marginInlineStart: 24, color: 'var(--text-secondary)', cursor: 'pointer' }}
                  >
                    <input
                      type={options.acceptMultiple ? 'checkbox' : 'radio'}
                      name="pick"
                      checked={picked.some((p) => keyOf(p) === keyOf({ courseId: course.id, lessonId: lesson.id }))}
                      onChange={() => toggle({ courseId: course.id, lessonId: lesson.id })}
                    />
                    {lesson.title}
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
          {error && <p role="alert" style={{ color: 'var(--error)' }}>{error}</p>}
          <button type="button" onClick={send} disabled={sending || picked.length === 0} style={buttonStyle}>
            {sending ? 'Sending…' : `Add ${picked.length || ''} to ${options.platform}`.replace('  ', ' ')}
          </button>
        </>
      )}
    </LtiShell>
  );
}
