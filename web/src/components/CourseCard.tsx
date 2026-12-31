'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { Heart, Star, User } from 'lucide-react';
import { authFetch, hasSession } from '@/lib/auth';

interface CourseCardProps {
  course: {
    id: string;
    title: string;
    slug: string;
    description?: string;
    price: string | number;
    currency?: string;
    thumbnail?: string;
    level?: string;
    language?: string;
    avgRating?: number;
    totalStudents?: number;
    instructor?: {
      user?: { first_name?: string; last_name?: string };
    };
    category?: { name?: string };
    _count?: { reviews?: number; purchases?: number };
    [key: string]: any;
  };
  initialWishlisted?: boolean;
}

export default function CourseCard({ course, initialWishlisted = false }: CourseCardProps) {
  const [wishlisted, setWishlisted] = useState(initialWishlisted);
  const [toggling, setToggling] = useState(false);
  const t = useTranslations('courseCard');
  const format = useFormatter();

  const handleToggleWishlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const signedIn = hasSession();
    if (!signedIn) {
      window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname)}`;
      return;
    }

    setToggling(true);
    try {
      const res = await authFetch(`/api/courses/${course.id}/wishlist`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json();
        setWishlisted(data.wishlisted);
      }
    } catch {}
    finally {
      setToggling(false);
    }
  };

  const instructorName = `${course.instructor?.user?.first_name || ''} ${course.instructor?.user?.last_name || ''}`.trim() || t('defaultInstructor');
  const price = Number(course.price);
  const formattedPrice = price === 0
    ? t('free')
    : format.number(price, { style: 'currency', currency: course.currency || 'ETB', minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const rating = Number(course.avgRating || 0);
  const reviews = course._count?.reviews ?? 0;

  return (
    <article className="course-card-lms" style={{ position: 'relative' }}>
        {/* Thumbnail & Badges */}
        <div className="course-thumb-wrap" style={{ aspectRatio: '16/9', height: 'auto' }}>
          <img
            className="course-thumb-img"
            src={course.thumbnail || '/assets/course-icon.png'}
            alt=""
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = '/assets/course-icon.png';
            }}
          />

          {/* Category Pill */}
          {course.category?.name && (
            <span style={{
              position: 'absolute', top: 10, insetInlineStart: 10,
              background: 'rgba(12, 59, 46, 0.92)', backdropFilter: 'blur(8px)',
              border: '1px solid var(--card-border)', borderRadius: 999,
              padding: '0.2rem 0.65rem', fontSize: '0.7rem', color: 'var(--text-primary)', fontWeight: 600,
              zIndex: 2,
            }}>
              {course.category.name}
            </span>
          )}

          {/* Wishlist Heart Button */}
          <button
            type="button"
            onClick={handleToggleWishlist}
            disabled={toggling}
            aria-pressed={wishlisted}
            aria-label={t('wishlist', { title: course.title })}
            title={wishlisted ? t('removeFromWishlist') : t('saveToWishlist')}
            style={{
              position: 'absolute', top: 10, insetInlineEnd: 10,
              width: 32, height: 32, borderRadius: '50%',
              background: wishlisted ? 'rgba(239, 68, 68, 0.9)' : 'rgba(9, 10, 15, 0.75)',
              backdropFilter: 'blur(8px)', border: '1px solid var(--card-border)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', transition: 'all 0.15s ease', color: wishlisted ? '#ffffff' : 'var(--error)',
              zIndex: 3,
            }}
          >
            <Heart size={15} fill={wishlisted ? '#ffffff' : 'transparent'} aria-hidden="true" />
          </button>
        </div>

        {/* Content Details */}
        <div style={{ padding: '1.1rem', display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'space-between' }}>
          <div>
            <h3 className="course-card-title" style={{
              fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.35rem',
              lineClamp: 2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
              lineHeight: 1.35,
            }}>
              <Link href={`/courses/${course.slug}`} className="stretched-link" style={{ textDecoration: 'none', color: 'inherit' }}>
                {course.title}
              </Link>
            </h3>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '0.65rem' }}>
              <User size={13} color="var(--accent)" aria-hidden="true" /> {instructorName}
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--card-border)', paddingTop: '0.65rem', marginTop: '0.4rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--warning)', fontSize: '0.82rem', fontWeight: 700 }}>
              {rating > 0 ? (
                <>
                  <Star size={14} fill="#f59e0b" aria-hidden="true" />
                  <span className="sr-only">{t('ratingLabel', { rating, reviews })}</span>
                  <span aria-hidden="true">{format.number(rating, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}</span>
                  {reviews > 0 && (
                    <span aria-hidden="true" style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: '0.75rem' }}>
                      ({format.number(reviews)})
                    </span>
                  )}
                </>
              ) : (
                <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{t('new')}</span>
              )}
            </div>

            <div className="course-card-price" style={{
              fontSize: '0.85rem', fontWeight: 800,
              color: Number(course.price) === 0 ? 'var(--pine-deep)' : '#ffffff',
              background: Number(course.price) === 0 ? 'var(--pine-light)' : 'var(--pine-deep)',
              padding: '3px 10px', borderRadius: 999,
            }}>
              {formattedPrice}
            </div>
          </div>
        </div>
    </article>
  );
}
