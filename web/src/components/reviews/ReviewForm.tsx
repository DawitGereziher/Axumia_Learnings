'use client';

import React, { useState } from 'react';
import { authFetch } from '@/lib/auth';
import { useTranslations } from 'next-intl';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

interface ReviewFormProps {
  courseId: string;
  onSuccess?: () => void;
  onCancel?: () => void;
}

export default function ReviewForm({ courseId, onSuccess, onCancel }: ReviewFormProps) {
  const ta = useTranslations('a11y');
  const t = useTranslations('ui.reviewsReviewForm');
  const [overallRating, setOverallRating] = useState(0);
  const [criteriaRatings, setCriteriaRatings] = useState({
    content_quality: 0,
    instructor_quality: 0,
    course_structure: 0,
    value_for_money: 0,
  });
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [pros, setPros] = useState<string[]>([]);
  const [newPro, setNewPro] = useState('');
  const [cons, setCons] = useState<string[]>([]);
  const [newCon, setNewCon] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [errorList, setErrorList] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  const addPro = () => {
    if (newPro.trim()) {
      setPros([...pros, newPro.trim()]);
      setNewPro('');
    }
  };

  const removePro = (index: number) => {
    setPros(pros.filter((_, i) => i !== index));
  };

  const addCon = () => {
    if (newCon.trim()) {
      setCons([...cons, newCon.trim()]);
      setNewCon('');
    }
  };

  const removeCon = (index: number) => {
    setCons(cons.filter((_, i) => i !== index));
  };

  const StarRating = ({ rating, onRate, label }: { rating: number; onRate: (r: number) => void; label: string }) => (
    <div style={{ marginBottom: '1rem' }}>
      <label style={{ display: 'block', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
        {label}
      </label>
      <div style={{ display: 'flex', gap: '0.25rem' }}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button aria-label={ta('rateStars', { count: star })}
            key={star}
            type="button"
            onClick={() => onRate(star)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              fontSize: '1.5rem',
              color: star <= rating ? '#fbbf24' : '#374151',
              transition: 'transform 0.1s',
            }}
            onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.2)'}
            onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
          >
            ★
          </button>
        ))}
      </div>
    </div>
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setErrorList([]);
    setWarnings([]);

    if (overallRating === 0) {
      setError(t('pleaseProvideAnOverall'));
      setSubmitting(false);
      return;
    }

    try {
      const reviewData = {
        overall_rating: overallRating,
        content_quality: criteriaRatings.content_quality || undefined,
        instructor_quality: criteriaRatings.instructor_quality || undefined,
        course_structure: criteriaRatings.course_structure || undefined,
        value_for_money: criteriaRatings.value_for_money || undefined,
        title: title || undefined,
        comment: comment || undefined,
        pros: pros.length > 0 ? pros : undefined,
        cons: cons.length > 0 ? cons : undefined,
      };

      
      const res = await authFetch(`/api/reviews/course/${courseId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reviewData),
      });

      const data = await res.json().catch(() => ({}));
      const asList = (v: unknown) =>
        Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];
      const serverWarnings = asList(data.warnings);

      if (!res.ok) {
        // An invalid review answers 400 { message, errors[], warnings[] }.
        const serverErrors = asList(data.errors);
        if (serverErrors.length > 0) {
          setError(t('reviewNotAccepted'));
          setErrorList(serverErrors);
        } else {
          const msg = Array.isArray(data.message) ? data.message.join(' ') : data.message;
          setError(msg || t('failedToSubmitReview'));
        }
        setWarnings(serverWarnings);
        setSubmitting(false);
        return;
      }

      if (serverWarnings.length > 0) {
        setWarnings(serverWarnings);
      }

      if (data.success) {
        if (onSuccess) onSuccess();
      }
    } catch (err: any) {
      setError(err.message || t('failedToSubmitReview'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="card" style={{ padding: '2rem', background: 'var(--card-bg)', borderRadius: 16 }}>
      <h3 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '1.5rem', color: 'var(--text-primary)' }}>
        {t('writeAReview')}
      </h3>

      {error && (
        <div role="alert" style={{
          background: 'rgba(239,68,68,0.1)',
          border: '1px solid rgba(239,68,68,0.3)',
          borderRadius: 8,
          padding: '0.75rem 1rem',
          color: 'var(--error)',
          marginBottom: '1rem',
          fontSize: '0.9rem',
        }}>
          {error}
          {errorList.length > 0 && (
            <ul style={{ margin: '0.5rem 0 0', paddingInlineStart: '1.25rem' }}>
              {errorList.map((e) => <li key={e}>{e}</li>)}
            </ul>
          )}
        </div>
      )}

      {warnings.length > 0 && (
        <div role="status" style={{
          background: 'rgba(251,191,36,0.1)',
          border: '1px solid rgba(251,191,36,0.3)',
          borderRadius: 8,
          padding: '0.75rem 1rem',
          color: 'var(--warning)',
          marginBottom: '1rem',
          fontSize: '0.9rem',
        }}>
          <strong>{t('note')}</strong>
          {warnings.length === 1 ? <> {warnings[0]}</> : (
            <ul style={{ margin: '0.35rem 0 0', paddingInlineStart: '1.25rem' }}>
              {warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <StarRating
          rating={overallRating}
          onRate={setOverallRating}
          label={t('overallRating')}
        />

        <div style={{ marginTop: '1.5rem', marginBottom: '1rem' }}>
          <label style={{ display: 'block', fontWeight: 600, marginBottom: '0.75rem', color: 'var(--text-primary)' }}>
            {t('detailedRatingsOptional')}
          </label>
          
          <StarRating
            rating={criteriaRatings.content_quality}
            onRate={(r) => setCriteriaRatings({ ...criteriaRatings, content_quality: r })}
            label={t('contentQuality')}
          />
          
          <StarRating
            rating={criteriaRatings.instructor_quality}
            onRate={(r) => setCriteriaRatings({ ...criteriaRatings, instructor_quality: r })}
            label={t('instructorQuality')}
          />
          
          <StarRating
            rating={criteriaRatings.course_structure}
            onRate={(r) => setCriteriaRatings({ ...criteriaRatings, course_structure: r })}
            label={t('courseStructure')}
          />
          
          <StarRating
            rating={criteriaRatings.value_for_money}
            onRate={(r) => setCriteriaRatings({ ...criteriaRatings, value_for_money: r })}
            label={t('valueForMoney')}
          />
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor="reviews-reviewform-reviewtitleoptional" style={{ display: 'block', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
            {t('reviewTitleOptional')}
          </label>
          <input id="reviews-reviewform-reviewtitleoptional"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('summarizeYourExperience')}
            style={{
              width: '100%',
              padding: '0.75rem',
              borderRadius: 8,
              border: '1px solid #374151',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.95rem',
            }}
          />
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor="reviews-reviewform-yourreviewoptional" style={{ display: 'block', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
            {t('yourReviewOptional')}
          </label>
          <textarea id="reviews-reviewform-yourreviewoptional"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={t('shareYourExperienceWith')}
            rows={4}
            style={{
              width: '100%',
              padding: '0.75rem',
              borderRadius: 8,
              border: '1px solid #374151',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.95rem',
              resize: 'vertical',
            }}
          />
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label style={{ display: 'block', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
            {t('whatYouLikedPros')}
          </label>
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <input aria-label={t('addAPro')}
              type="text"
              value={newPro}
              onChange={(e) => setNewPro(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), addPro())}
              placeholder={t('addAPro')}
              style={{
                flex: 1,
                padding: '0.5rem 0.75rem',
                borderRadius: 6,
                border: '1px solid #374151',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '0.9rem',
              }}
            />
            <button
              type="button"
              onClick={addPro}
              style={{
                padding: '0.5rem 1rem',
                borderRadius: 6,
                background: '#16a34a',
                color: '#fff',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 500,
              }}
            >
              {t('add')}
            </button>
          </div>
          {pros.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {pros.map((pro, index) => (
                <span
                  key={index}
                  style={{
                    background: 'rgba(16,163,74,0.2)',
                    color: 'var(--success)',
                    padding: '0.25rem 0.75rem',
                    borderRadius: 16,
                    fontSize: '0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                  }}
                >
                  ✓ {pro}
                  <button aria-label={t('removePro')}
                    type="button"
                    onClick={() => removePro(index)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--success)',
                      cursor: 'pointer',
                      fontSize: '1rem',
                      lineHeight: 1,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div style={{ marginBottom: '1.5rem' }}>
          <label style={{ display: 'block', fontWeight: 500, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
            {t('whatCouldBeImproved')}
          </label>
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <input aria-label={t('addACon')}
              type="text"
              value={newCon}
              onChange={(e) => setNewCon(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), addCon())}
              placeholder={t('addACon')}
              style={{
                flex: 1,
                padding: '0.5rem 0.75rem',
                borderRadius: 6,
                border: '1px solid #374151',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '0.9rem',
              }}
            />
            <button
              type="button"
              onClick={addCon}
              style={{
                padding: '0.5rem 1rem',
                borderRadius: 6,
                background: '#dc2626',
                color: '#fff',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 500,
              }}
            >
              {t('add')}
            </button>
          </div>
          {cons.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {cons.map((con, index) => (
                <span
                  key={index}
                  style={{
                    background: 'rgba(220,38,38,0.2)',
                    color: 'var(--error)',
                    padding: '0.25rem 0.75rem',
                    borderRadius: 16,
                    fontSize: '0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                  }}
                >
                  ✗ {con}
                  <button aria-label={t('removeCon')}
                    type="button"
                    onClick={() => removeCon(index)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--error)',
                      cursor: 'pointer',
                      fontSize: '1rem',
                      lineHeight: 1,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '1rem' }}>
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary"
            style={{
              flex: 1,
              padding: '0.85rem',
              fontSize: '1rem',
              fontWeight: 600,
              opacity: submitting ? 0.7 : 1,
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting ? t('submitting') : t('submitReview')}
          </button>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              style={{
                padding: '0.85rem 1.5rem',
                borderRadius: 8,
                background: '#374151',
                color: '#fff',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 500,
              }}
            >
              {t('cancel')}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}