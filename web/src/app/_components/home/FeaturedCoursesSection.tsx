import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Star, Users } from 'lucide-react';
import Highlight from '@/components/Highlight';

// ── Types matching the API response ──────────────────────────────────────────

interface ApiCourse {
  id: string;
  slug: string;
  title: string;
  description?: string;
  price: string | number;
  level?: string;
  thumbnail_url?: string;
  total_lessons: number;
  avgRating?: number;
  _count?: { purchases: number; reviews: number };
  instructor?: {
    user?: { first_name?: string; last_name?: string };
  };
}

interface FeaturedCoursesSectionProps {
  courses: ApiCourse[];
}

// ── Server component — receives pre-fetched courses as props ─────────────────

export async function FeaturedCoursesSection({ courses }: FeaturedCoursesSectionProps) {
  if (!courses.length) return null;
  const t = await getTranslations('home');
  const format = await getFormatter();

  return (
    <section style={{ padding: '4rem 0' }}>
      <div className="container">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '2rem' }}>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--highlight-text)', marginBottom: '0.5rem' }}>
              {t('featuredEyebrow')}
            </div>
            <h2 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: 'clamp(1.6rem, 3vw, 2.2rem)', letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>
              {t.rich('featuredTitle', { hl: (chunks) => <Highlight>{chunks}</Highlight> })}
            </h2>
          </div>
          <Link href="/courses" style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--accent-text)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4 }}>
            {t('featuredViewAll')} <span aria-hidden="true" className="flip-rtl" style={{ display: 'inline-block' }}>→</span>
          </Link>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '1.5rem' }}>
          {courses.map((course) => {
            const instructorName = course.instructor?.user
              ? `${course.instructor.user.first_name ?? ''} ${course.instructor.user.last_name ?? ''}`.trim()
              : t('defaultInstructor');
            const rating = course.avgRating ?? 0;
            const enrolledCount = course._count?.purchases ?? 0;
            const price = Number(course.price);

            return (
              <Link
                key={course.id}
                href={`/courses/${course.slug}`}
                style={{ textDecoration: 'none', display: 'block' }}
              >
                <div className="course-card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                  {/* Thumbnail */}
                  <div style={{
                    height: 180, borderRadius: '12px 12px 0 0', overflow: 'hidden',
                    background: 'linear-gradient(135deg, #0c3b2e 0%, #1a5c45 100%)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={course.thumbnail_url || '/assets/course-icon.png'}
                      alt=""
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = '/assets/course-icon.png';
                      }}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  </div>

                  {/* Content */}
                  <div style={{ padding: '1.25rem', flex: 1, display: 'flex', flexDirection: 'column' }}>
                    {course.level && (
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#0c3b2e', marginBottom: '0.5rem' }}>
                        {course.level}
                      </span>
                    )}
                    <h3 style={{ fontWeight: 700, fontSize: '0.95rem', lineHeight: 1.4, color: '#0f172a', marginBottom: '0.5rem', flex: 1 }}>
                      {course.title}
                    </h3>
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
                      {instructorName}
                    </p>

                    {/* Stats */}
                    <div style={{ display: 'flex', gap: '1rem', marginBottom: '0.75rem' }}>
                      {rating > 0 && (
                        <span style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: '0.78rem', fontWeight: 600, color: 'var(--warning)' }}>
                          <Star size={12} fill="#f59e0b" aria-hidden="true" /> {t('rating', { rating })}
                        </span>
                      )}
                      {enrolledCount > 0 && (
                        <span style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          <Users size={12} aria-hidden="true" /> {t('enrolled', { count: enrolledCount })}
                        </span>
                      )}
                    </div>

                    {/* Price */}
                    <div style={{ fontWeight: 800, fontSize: '1.05rem', color: '#0c3b2e' }}>
                      {price === 0 ? t('free') : format.number(price, 'etb')}
                    </div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// ── Skeleton shown while courses are loading (for Suspense) ──────────────────

export function FeaturedCoursesSkeleton() {
  return (
    <section style={{ padding: '4rem 0' }}>
      <div className="container">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '1.5rem' }}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="course-card" style={{ height: 340 }}>
              <div style={{ height: 180, background: '#e2e8f0', borderRadius: '12px 12px 0 0', animation: 'pulse 1.5s ease infinite' }} />
              <div style={{ padding: '1.25rem' }}>
                <div style={{ height: 14, background: '#e2e8f0', borderRadius: 4, marginBottom: 10, width: '60%' }} />
                <div style={{ height: 14, background: '#e2e8f0', borderRadius: 4, marginBottom: 8, width: '90%' }} />
                <div style={{ height: 14, background: '#e2e8f0', borderRadius: 4, width: '40%' }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
