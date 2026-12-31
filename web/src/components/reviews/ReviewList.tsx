'use client';

import React, { useState, useEffect } from 'react';
import { authFetch } from '@/lib/auth';
import { useTranslations, useFormatter } from 'next-intl';
import ReportReviewDialog, { type ReportReason } from './ReportReviewDialog';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

interface Review {
  id: string;
  overall_rating: number;
  content_quality: number;
  instructor_quality: number;
  course_structure: number;
  value_for_money: number;
  title?: string;
  comment?: string;
  pros?: string[];
  cons?: string[];
  completion_percentage?: number;
  is_verified: boolean;
  is_featured: boolean;
  helpful_count: number;
  reply_count: number;
  created_at: string;
  user: {
    id: string;
    first_name: string;
    last_name: string;
    image?: string;
  };
  instructorResponse?: any;
}

interface ReviewListProps {
  courseId: string;
  showWriteReview?: boolean;
  onWriteReview?: () => void;
  userHasReviewed?: boolean;
}

const getFullUrl = (url?: string | null) => {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) {
    return url;
  }
  const domain = process.env.NEXT_PUBLIC_R2_PUBLIC_DOMAIN || 'https://pub-690cc2b08ff243269c59174e79778c39.r2.dev';
  return `${domain.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;
};

export default function ReviewList({ courseId, showWriteReview, onWriteReview, userHasReviewed }: ReviewListProps) {
  const format = useFormatter();
  const t = useTranslations('ui.reviewsReviewList');
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({
    is_verified: false,
    is_featured: false,
    min_rating: 0,
    sort_by: 'recent' as 'recent' | 'helpful' | 'rating_high' | 'rating_low',
  });
  const [expandedReview, setExpandedReview] = useState<string | null>(null);
  const [votedReviews, setVotedReviews] = useState<Record<string, boolean>>({});
  const [reportedReviews, setReportedReviews] = useState<Record<string, boolean>>({});

  const handleVoteHelpful = async (reviewId: string) => {
    try {
      const res = await authFetch(`/api/reviews/${reviewId}/helpful`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setReviews(prev => prev.map(r => r.id === reviewId ? { ...r, helpful_count: data.helpful_count } : r));
        setVotedReviews(prev => ({ ...prev, [reviewId]: data.voted }));
      }
    } catch (e) {
      console.error('Failed to vote review helpful', e);
    }
  };

  // The review being reported; the dialog asks why (part 22)
  const [reporting, setReporting] = useState<string | null>(null);
  const handleReport = (reviewId: string) => {
    if (reportedReviews[reviewId]) return;
    setReporting(reviewId);
  };
  const sendReport = async (reason: ReportReason, description: string): Promise<string | null> => {
    const reviewId = reporting;
    if (!reviewId) return null;
    try {
      const res = await authFetch(`/api/reviews/${reviewId}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, ...(description ? { description } : {}) }),
      });
      // 409: this person already reported it, which is the outcome they wanted
      if (res.ok || res.status === 409) {
        setReportedReviews(prev => ({ ...prev, [reviewId]: true }));
        setReporting(null);
        return null;
      }
      if (res.status === 401) return t('reportSignIn');
      const data = await res.json().catch(() => ({}));
      return typeof data?.message === 'string' ? data.message : t('reportFailed');
    } catch {
      return t('reportFailed');
    }
  };

  const fetchReviews = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (filters.is_verified) params.append('is_verified', 'true');
      if (filters.is_featured) params.append('is_featured', 'true');
      if (filters.min_rating > 0) params.append('min_rating', filters.min_rating.toString());
      params.append('sort_by', filters.sort_by);
      params.append('limit', '20');

      
      const res = await authFetch(`/api/reviews/course/${courseId}?${params.toString()}`);
      const data = await res.json();
      
      if (!res.ok) throw new Error(data.message || t('failedToFetchReviews'));
      setReviews(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReviews();
  }, [courseId, filters]);

  const StarDisplay = ({ rating, size = '1rem' }: { rating: number; size?: string }) => (
    <div style={{ display: 'flex', gap: '0.1rem' }}>
      {[1, 2, 3, 4, 5].map((star) => (
        <span
          key={star}
          style={{
            color: star <= rating ? '#fbbf24' : '#374151',
            fontSize: size,
          }}
        >
          ★
        </span>
      ))}
    </div>
  );

  const ReviewCard = ({ review }: { review: Review }) => {
    const isExpanded = expandedReview === review.id;
    const avatarUrl = getFullUrl(review.user.image);

    return (
      <div
        className="card"
        style={{
          padding: '1.5rem',
          marginBottom: '1rem',
          background: 'var(--card-bg)',
          borderRadius: 12,
          border: review.is_featured ? '1px solid #fbbf24' : undefined,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                background: avatarUrl 
                  ? `url(${avatarUrl}) center/cover` 
                  : '#374151',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.2rem',
                color: 'var(--text-muted)',
              }}
            >
              {avatarUrl ? '' : review.user.first_name?.[0] || 'U'}
            </div>
            <div>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
                {review.user.first_name} {review.user.last_name}
                {review.is_verified && (
                  <span style={{
                    marginInlineStart: '0.5rem',
                    background: 'rgba(16,185,129,0.2)',
                    color: 'var(--success)',
                    padding: '0.15rem 0.5rem',
                    borderRadius: 4,
                    fontSize: '0.7rem',
                    fontWeight: 500,
                  }}>
                    {t('verified')}
                  </span>
                )}
                {review.is_featured && (
                  <span style={{
                    marginInlineStart: '0.5rem',
                    background: 'rgba(251,191,36,0.2)',
                    color: 'var(--warning)',
                    padding: '0.15rem 0.5rem',
                    borderRadius: 4,
                    fontSize: '0.7rem',
                    fontWeight: 500,
                  }}>
                    {t('featured')}
                  </span>
                )}
              </div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                {format.dateTime(new Date(review.created_at), { dateStyle: 'medium' })}
                {review.completion_percentage !== undefined && (
                  <span style={{ marginInlineStart: '0.5rem' }}>
                    {t('completed', { completionPercentage: review.completion_percentage ?? '' })}
                  </span>
                )}
              </div>
            </div>
          </div>
          <StarDisplay rating={review.overall_rating} />
        </div>

        {review.title && (
          <h4 style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
            {review.title}
          </h4>
        )}

        <div style={{ color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '1rem' }}>
          {isExpanded || (review.comment && review.comment.length < 200)
            ? review.comment
            : review.comment?.slice(0, 200) + '...'}
          {review.comment && review.comment.length >= 200 && (
            <button
              onClick={() => setExpandedReview(isExpanded ? null : review.id)}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--highlight-text)',
                cursor: 'pointer',
                marginInlineStart: '0.5rem',
                fontSize: '0.9rem',
              }}
            >
              {isExpanded ? t('showLess') : t('readMore')}
            </button>
          )}
        </div>

        {/* Detailed ratings */}
        {(review.content_quality > 0 || review.instructor_quality > 0 || 
          review.course_structure > 0 || review.value_for_money > 0) && (
          <div style={{
            background: 'var(--bg-surface)',
            padding: '0.75rem',
            borderRadius: 8,
            marginBottom: '1rem',
            fontSize: '0.85rem',
          }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.5rem' }}>
              {review.content_quality > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('contentQuality')}</span>
                  <StarDisplay rating={review.content_quality} size="0.8rem" />
                </div>
              )}
              {review.instructor_quality > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('instructorQuality')}</span>
                  <StarDisplay rating={review.instructor_quality} size="0.8rem" />
                </div>
              )}
              {review.course_structure > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('courseStructure')}</span>
                  <StarDisplay rating={review.course_structure} size="0.8rem" />
                </div>
              )}
              {review.value_for_money > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('valueForMoney')}</span>
                  <StarDisplay rating={review.value_for_money} size="0.8rem" />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Pros and Cons */}
        {(review.pros?.length || review.cons?.length) && (
          <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem' }}>
            {review.pros?.length && (
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 500, color: 'var(--success)', marginBottom: '0.5rem', fontSize: '0.9rem' }}>
                  {t('pros')}
                </div>
                <ul style={{ margin: 0, paddingInlineStart: '1rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  {review.pros.map((pro, i) => (
                    <li key={i}>{pro}</li>
                  ))}
                </ul>
              </div>
            )}
            {review.cons?.length && (
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 500, color: 'var(--error)', marginBottom: '0.5rem', fontSize: '0.9rem' }}>
                  {t('cons')}
                </div>
                <ul style={{ margin: 0, paddingInlineStart: '1rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  {review.cons.map((con, i) => (
                    <li key={i}>{con}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Instructor Response */}
        {review.instructorResponse && (
          <div style={{
            background: 'rgba(99,102,241,0.1)',
            border: '1px solid rgba(99,102,241,0.3)',
            borderRadius: 8,
            padding: '1rem',
            marginBottom: '1rem',
          }}>
            <div style={{ fontWeight: 600, color: 'var(--highlight-text)', marginBottom: '0.5rem', fontSize: '0.9rem' }}>
              {t('instructorResponse')}
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.5 }}>
              {review.instructorResponse.response}
            </div>
          </div>
        )}

        {/* Actions */}
        <div style={{ display: 'flex', gap: '1rem', fontSize: '0.85rem', color: 'var(--text-muted)', alignItems: 'center' }}>
          <button
            onClick={() => handleVoteHelpful(review.id)}
            style={{
              background: votedReviews[review.id] ? 'rgba(12,59,46,0.15)' : 'none',
              border: votedReviews[review.id] ? '1px solid var(--accent)' : '1px solid transparent',
              borderRadius: 6,
              padding: '0.2rem 0.5rem',
              color: votedReviews[review.id] ? 'var(--accent)' : 'var(--text-muted)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontWeight: votedReviews[review.id] ? 700 : 500,
              transition: 'all 0.15s ease',
            }}
          >
            {t('helpful', { helpfulCount: review.helpful_count ?? '' })}
          </button>
          <span>•</span>
          <span>{t('replies', { replyCount: review.reply_count ?? '' })}</span>
          <span>•</span>
          <button
            type="button"
            onClick={() => handleReport(review.id)}
            disabled={reportedReviews[review.id]}
            aria-haspopup="dialog"
            style={{
              background: 'none',
              border: 'none',
              color: reportedReviews[review.id] ? 'var(--error)' : 'var(--text-muted)',
              cursor: reportedReviews[review.id] ? 'default' : 'pointer',
              fontWeight: reportedReviews[review.id] ? 600 : 400,
            }}
          >
            {reportedReviews[review.id] ? t('reported') : t('report')}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div>
      {reporting && <ReportReviewDialog onSubmit={sendReport} onClose={() => setReporting(null)} />}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <h3 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          {t('reviews', { reviewsCount: reviews.length })}
        </h3>
        {showWriteReview && !userHasReviewed && (
          <button
            onClick={onWriteReview}
            className="btn-primary"
            style={{ padding: '0.75rem 1.5rem', fontSize: '0.9rem' }}
          >
            {t('writeAReview')}
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: '1rem', marginBottom: '1.5rem', background: 'var(--card-bg)', borderRadius: 12 }}>
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            <input
              type="checkbox"
              checked={filters.is_verified}
              onChange={(e) => setFilters({ ...filters, is_verified: e.target.checked })}
              style={{ marginInlineEnd: '0.5rem' }}
            />
            {t('verifiedOnly')}
          </label>
          <label style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            <input
              type="checkbox"
              checked={filters.is_featured}
              onChange={(e) => setFilters({ ...filters, is_featured: e.target.checked })}
              style={{ marginInlineEnd: '0.5rem' }}
            />
            {t('featuredOnly')}
          </label>
          <select
            aria-label={t('filterByRating')}
            value={filters.min_rating}
            onChange={(e) => setFilters({ ...filters, min_rating: parseInt(e.target.value) })}
            style={{
              padding: '0.5rem',
              borderRadius: 6,
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              border: '1px solid #374151',
              fontSize: '0.9rem',
            }}
          >
            <option value="0">{t('allRatings')}</option>
            <option value="4">{t('n4Stars')}</option>
            <option value="3">{t('n3Stars')}</option>
            <option value="2">{t('n2Stars')}</option>
            <option value="1">{t('n1Stars')}</option>
          </select>
          <select
            aria-label={t('sortReviews')}
            value={filters.sort_by}
            onChange={(e) => setFilters({ ...filters, sort_by: e.target.value as any })}
            style={{
              padding: '0.5rem',
              borderRadius: 6,
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              border: '1px solid #374151',
              fontSize: '0.9rem',
            }}
          >
            <option value="recent">{t('mostRecent')}</option>
            <option value="helpful">{t('mostHelpful')}</option>
            <option value="rating_high">{t('highestRated')}</option>
            <option value="rating_low">{t('lowestRated')}</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
          {t('loadingReviews')}
        </div>
      ) : error ? (
        <div style={{
          background: 'rgba(239,68,68,0.1)',
          border: '1px solid rgba(239,68,68,0.3)',
          borderRadius: 8,
          padding: '1rem',
          color: 'var(--error)',
          textAlign: 'center',
        }}>
          {error}
        </div>
      ) : reviews.length === 0 ? (
        <div className="glass" style={{ padding: '2rem', borderRadius: 12, textAlign: 'center', color: 'var(--text-muted)' }}>
          {t('noReviewsYetBe')}
        </div>
      ) : (
        <div>
          {reviews.map((review) => (
            <ReviewCard key={review.id} review={review} />
          ))}
        </div>
      )}
    </div>
  );
}