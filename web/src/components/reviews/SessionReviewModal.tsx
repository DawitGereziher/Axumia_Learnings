'use client';

import React, { useState } from 'react';
import { Star, X, CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { useTranslations } from 'next-intl';
import { useModal } from '@/lib/useModal';

interface SessionReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookingId?: string;
  helpSessionId?: string;
  instructorName: string;
  onSuccess?: () => void;
}

export default function SessionReviewModal({
  isOpen,
  onClose,
  bookingId,
  helpSessionId,
  instructorName,
  onSuccess,
}: SessionReviewModalProps) {
  const ta = useTranslations('a11y');
  const modalRef = useModal(true, () => { onClose(); });
  const t = useTranslations('ui.reviewsSessionReviewModal');
  const [overallRating, setOverallRating] = useState(5);
  const [hoverOverall, setHoverOverall] = useState(0);

  const [teachingStyleRating, setTeachingStyleRating] = useState(5);
  const [hoverStyle, setHoverStyle] = useState(0);

  const [communicationRating, setCommunicationRating] = useState(5);
  const [hoverComm, setHoverComm] = useState(0);

  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const endpoint = bookingId
        ? `/api/reviews/sessions/booking/${bookingId}`
        : `/api/reviews/sessions/help/${helpSessionId}`;

      const res = await authFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          overall_rating: overallRating,
          teaching_style_rating: teachingStyleRating,
          communication_rating: communicationRating,
          comment: comment.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || t('failedToSubmitReview'));

      setSuccess(true);
      if (onSuccess) onSuccess();
      setTimeout(() => {
        setSuccess(false);
        onClose();
      }, 1500);
    } catch (err: any) {
      setError(err.message || t('failedToSubmitReview'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      background: 'rgba(0, 0, 0, 0.65)', backdropFilter: 'blur(6px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '1rem',
    }}>
      <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="components-reviews-sessionreviewmodal-modal-1-title" style={{
        background: 'var(--card-bg, #0f172a)',
        border: '1px solid var(--card-border, var(--card-border))',
        borderRadius: 24, padding: '2rem',
        maxWidth: 520, width: '100%',
        boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
        position: 'relative',
      }}>
        {/* Close Button */}
        <button aria-label={ta('close')}
          onClick={onClose}
          style={{
            position: 'absolute', top: '1.25rem', insetInlineEnd: '1.25rem',
            background: 'none', border: 'none', color: 'var(--text-muted, #94a3b8)',
            cursor: 'pointer', padding: 4,
          }}
        >
          <X size={20} />
        </button>

        {success ? (
          <div style={{ textAlign: 'center', padding: '2rem 1rem' }}>
            <CheckCircle2 size={48} color="var(--success)" style={{ margin: '0 auto 1rem' }} />
            <h3 id="components-reviews-sessionreviewmodal-modal-1-title" style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--text-primary, #fff)', marginBottom: '0.5rem' }}>
              {t('thankYouForYour')}
            </h3>
            <p style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '0.9rem' }}>
              {t('yourReviewOfS', { instructorName: instructorName ?? '' })}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
              <Sparkles size={20} color="var(--warning)" />
              <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary, #fff)', margin: 0 }}>
                {t('reviewTeacherSLearning')}
              </h2>
            </div>
            <p style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '0.85rem', marginBottom: '1.5rem', lineHeight: 1.5 }}>
              {t('howWasYourLive')}{' '}<strong style={{ color: 'var(--text-primary, #fff)' }}>{instructorName}</strong>{t('rateTheirTeachingMethod')}
            </p>

            {/* Criteria 1: Overall Rating */}
            <div style={{ marginBottom: '1.25rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border, var(--card-border))', borderRadius: 14, padding: '0.85rem 1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary, #fff)' }}>
                  {t('overallSessionQuality')}
                </span>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--warning)' }}>
                  {hoverOverall || overallRating} / 5
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button aria-label={ta('rateStars', { count: star })}
                    key={star}
                    type="button"
                    onClick={() => setOverallRating(star)}
                    onMouseEnter={() => setHoverOverall(star)}
                    onMouseLeave={() => setHoverOverall(0)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}
                  >
                    <Star
                      size={24}
                      fill={(hoverOverall || overallRating) >= star ? '#f59e0b' : 'none'}
                      color="var(--warning)"
                    />
                  </button>
                ))}
              </div>
            </div>

            {/* Criteria 2: Teaching & Learning Style */}
            <div style={{ marginBottom: '1.25rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border, var(--card-border))', borderRadius: 14, padding: '0.85rem 1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary, #fff)' }}>
                    {t('teachingLearningStyle')}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted, #94a3b8)' }}>
                    {t('patienceClarityOfExplanation')}
                  </div>
                </div>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--highlight-text)' }}>
                  {hoverStyle || teachingStyleRating} / 5
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: '0.3rem' }}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button aria-label={ta('rateStars', { count: star })}
                    key={star}
                    type="button"
                    onClick={() => setTeachingStyleRating(star)}
                    onMouseEnter={() => setHoverStyle(star)}
                    onMouseLeave={() => setHoverStyle(0)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}
                  >
                    <Star
                      size={22}
                      fill={(hoverStyle || teachingStyleRating) >= star ? '#fde047' : 'none'}
                      color="var(--highlight-text)"
                    />
                  </button>
                ))}
              </div>
            </div>

            {/* Criteria 3: Communication & Clarity */}
            <div style={{ marginBottom: '1.25rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border, var(--card-border))', borderRadius: 14, padding: '0.85rem 1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary, #fff)' }}>
                    {t('communicationResponsiveness')}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted, #94a3b8)' }}>
                    {t('activeListeningAnsweringQuestions')}
                  </div>
                </div>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--success)' }}>
                  {hoverComm || communicationRating} / 5
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: '0.3rem' }}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button aria-label={ta('rateStars', { count: star })}
                    key={star}
                    type="button"
                    onClick={() => setCommunicationRating(star)}
                    onMouseEnter={() => setHoverComm(star)}
                    onMouseLeave={() => setHoverComm(0)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}
                  >
                    <Star
                      size={22}
                      fill={(hoverComm || communicationRating) >= star ? '#10b981' : 'none'}
                      color="var(--success)"
                    />
                  </button>
                ))}
              </div>
            </div>

            {/* Feedback Comment */}
            <div style={{ marginBottom: '1.25rem' }}>
              <label htmlFor="reviews-sessionreviewmodal-feedbackonteachers" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary, #fff)', marginBottom: '0.5rem' }}>
                {t('feedbackOnTeacherS')}
              </label>
              <textarea id="reviews-sessionreviewmodal-feedbackonteachers"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={t('whatDidYouLike')}
                rows={3}
                style={{
                  width: '100%', padding: '0.75rem 1rem', borderRadius: 12,
                  background: 'var(--bg-secondary, rgba(255,255,255,0.05))',
                  border: '1px solid var(--card-border, var(--card-border))',
                  color: 'var(--text-primary, #fff)', fontSize: '0.88rem', resize: 'vertical',
                  outline: 'none', fontFamily: 'inherit',
                }}
              />
            </div>

            {error && (
              <div style={{ padding: '0.65rem 0.9rem', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: 10, color: 'var(--error)', fontSize: '0.82rem', marginBottom: '1rem' }}>
                {error}
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: '0.65rem 1.25rem', borderRadius: 999,
                  background: 'transparent', border: '1px solid var(--card-border, var(--card-border))',
                  color: 'var(--text-secondary, #94a3b8)', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer',
                }}
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  padding: '0.65rem 1.5rem', borderRadius: 999,
                  background: 'var(--pine-deep, #0c3b2e)', border: 'none',
                  color: '#ffffff', fontWeight: 700, fontSize: '0.85rem',
                  cursor: submitting ? 'not-allowed' : 'pointer',
                  display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                  boxShadow: '0 4px 14px rgba(12, 59, 46, 0.35)',
                }}
              >
                {submitting ? <Loader2 size={16} className="animate-spin" /> : null}
                {submitting ? t('submitting') : t('submitSessionReview')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
