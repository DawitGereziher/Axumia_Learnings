'use client';

import React, { useEffect, useState, use } from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { initiateUnifiedCheckout } from '@/lib/checkout';
import { paymentsApi, type CouponQuote } from '@/lib/api';
import ReviewStats from '@/components/reviews/ReviewStats';
import ReviewList from '@/components/reviews/ReviewList';
import ReviewForm from '@/components/reviews/ReviewForm';
import LessonMedia from '@/components/media/LessonMedia';
import Dialog from '@/components/Dialog';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import {
  Star,
  Play,
  CheckCircle2,
  ShieldCheck,
  Award,
  Clock,
  BookOpen,
  Globe,
  Users,
  FileText,
  Lock,
  ChevronDown,
  ChevronUp,
  Share2,
  Check,
  Calendar,
  Sparkles,
  Download,
  AlertCircle,
  X,
  Heart,
} from 'lucide-react';


function uuidToString(uuid: any): string {
  if (!uuid) return '';
  if (typeof uuid === 'string') return uuid;
  if (typeof uuid === 'object') {
    if (uuid.type === 'Buffer' && Array.isArray(uuid.data)) {
      const hex = uuid.data.map((b: number) => b.toString(16).padStart(2, '0')).join('');
      if (hex.length === 32) {
        return [
          hex.substring(0, 8),
          hex.substring(8, 12),
          hex.substring(12, 16),
          hex.substring(16, 20),
          hex.substring(20, 32),
        ].join('-');
      }
      return hex;
    }
    if (uuid.id) return uuidToString(uuid.id);
  }
  return String(uuid);
}

function formatDuration(seconds?: number | null) {
  if (!seconds) return '';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function CourseSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = use(params);
  const slug = resolvedParams.slug;
  const { user } = useAuth();
  const t = useTranslations('course');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();

  const [course, setCourse] = useState<any>(null);
  const [purchased, setPurchased] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [buying, setBuying] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [coupon, setCoupon] = useState<CouponQuote | null>(null);
  const [couponError, setCouponError] = useState('');
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [userHasReviewed, setUserHasReviewed] = useState(false);
  const [wishlisted, setWishlisted] = useState(false);
  const [togglingWishlist, setTogglingWishlist] = useState(false);

  // Video player modal / inline state
  const [activeLesson, setActiveLesson] = useState<any>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [contentType, setContentType] = useState<string | null>(null);
  const [loadingVideo, setLoadingVideo] = useState(false);
  const [showVideoModal, setShowVideoModal] = useState(false);

  // Accordion state for course sections
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  const isOwnerOrAdmin = user && course && (
    user.role === 'admin' ||
    user.id === course.instructor?.user_id ||
    user.id === course.instructor?.user?.id
  );

  const [purchaseVerified, setPurchaseVerified] = useState(false);

  const fetchCourse = async () => {
    try {
      // authFetch sends the session when there is one, so buyers can still open an archived course.
      const res = await authFetch(`/api/courses/${slug}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || t('notFound'));
      setCourse(data);

      // Open all sections by default if sections exist
      if (data.sections && data.sections.length > 0) {
        const initial: Record<string, boolean> = {};
        data.sections.forEach((sec: any) => { initial[sec.id] = true; });
        setOpenSections(initial);
      }

      if (user && data.id) {
        const courseId = uuidToString(data.id);
        authFetch(`/api/courses/${courseId}/check-purchase`)
          .then(r => r.ok ? r.json() : null)
          .then(d => {
            if (d) setPurchased(d.purchased);
          })
          .catch(() => {});

        authFetch('/api/courses/wishlist/mine')
          .then(r => r.ok ? r.json() : [])
          .then((items: any[]) => {
            if (Array.isArray(items)) {
              setWishlisted(items.some((c: any) => c.id === courseId || c.slug === slug));
            }
          })
          .catch(() => {});
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleWishlist = async () => {
    if (!user) {
      router.push(`/login?redirect=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    if (!course?.id) return;
    const courseId = uuidToString(course.id);
    setTogglingWishlist(true);
    try {
      const res = await authFetch(`/api/courses/${courseId}/wishlist`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setWishlisted(data.wishlisted);
      }
    } catch {}
    finally {
      setTogglingWishlist(false);
    }
  };

  useEffect(() => {
    fetchCourse();
  }, [slug, user]);

  useEffect(() => {
    if (!purchaseVerified && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('enrolled') === '1') {
        setPurchaseVerified(true);
        window.history.replaceState({}, '', window.location.pathname);
        if (user && course?.id) {
          const courseId = uuidToString(course.id);
          authFetch(`/api/courses/${courseId}/check-purchase`)
            .then(r => r.ok ? r.json() : null)
            .then(d => { if (d) setPurchased(d.purchased); })
            .catch(() => {});
        }
      }
    }
  }, [course, user]);

  const handleEnroll = async () => {
    if (!user) { router.push('/login'); return; }
    setBuying(true);
    setError('');
    try {
      const courseId = uuidToString(course.id);
      const isFree = Number(course.price) === 0;

      await initiateUnifiedCheckout({
        entityType: 'course',
        entityId: courseId,
        isFree,
        couponCode: isFree ? undefined : coupon?.code,
        onSuccess: (res) => {
          if (res.enrolledDirectly) {
            setPurchased(true);
            setBuying(false);
          }
        },
        onError: (err) => {
          setError(err.message);
          setBuying(false);
        },
      });
    } catch (err: any) {
      setError(err.message || t('paymentFailed'));
      setBuying(false);
    }
  };

  const handleApplyCoupon = async () => {
    const code = couponInput.trim();
    if (!code) return;
    setCheckingCoupon(true);
    setCouponError('');
    try {
      const quote = await paymentsApi.quoteCoupon(code, uuidToString(course.id));
      setCoupon(quote);
    } catch (err: any) {
      setCoupon(null);
      setCouponError(err?.message || t('couponInvalid'));
    } finally {
      setCheckingCoupon(false);
    }
  };

  const handleDownloadMaterial = async (materialId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await authFetch(`/api/courses/materials/${materialId}/download-url`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || t('downloadFailed'));
      window.open(data.url, '_blank');
    } catch (err: any) {
      alert(err.message || t('downloadFailed'));
    }
  };

  const handlePlayLesson = async (lesson: any) => {
    if (!purchased && !isOwnerOrAdmin && !lesson.is_free_preview) {
      setError(t('enrollToUnlock'));
      return;
    }
    if (!user) {
      router.push('/login');
      return;
    }

    setActiveLesson(lesson);
    setLoadingVideo(true);
    setShowVideoModal(true);
    setError('');
    try {
      const lessonId = uuidToString(lesson.id);
      const res = await authFetch(`/api/courses/lessons/${lessonId}/video-url`);
      const data = await res.json();
      if (!res.ok) throw new Error(t('lessonLoadFailed'));
      setVideoUrl(data.url);
      setContentType(data.content_type || lesson.content_type || 'video');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoadingVideo(false);
    }
  };

  const toggleSection = (sectionId: string) => {
    setOpenSections(prev => ({ ...prev, [sectionId]: !prev[sectionId] }));
  };

  if (loading) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div role="status" aria-label={t('loading')} style={{ width: 40, height: 40, borderRadius: '50%', border: '3px solid #16a34a', borderTopColor: 'transparent', animation: 'spin 0.8s linear infinite' }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </main>
    );
  }

  if (error && !course) {
    return (
      <main>
        <Navbar />
        <div className="container section" style={{ paddingTop: 120, textAlign: 'center' }}>
          <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 12, padding: '2rem', maxWidth: 500, margin: '0 auto' }}>
            <AlertCircle size={36} color="#ef4444" aria-hidden="true" style={{ marginBottom: '1rem' }} />
            <h1 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem' }}>{t('notFoundTitle')}</h1>
            <p style={{ color: '#94a3b8', fontSize: '0.9rem', marginBottom: '1.5rem' }}>{error}</p>
            <Link href="/courses" className="btn-primary" style={{ padding: '0.75rem 1.5rem', fontSize: '0.9rem' }}>
              {t('browseCourses')}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const instructorUser = course.instructor?.user || {};
  const instructorName = `${instructorUser.first_name || ''} ${instructorUser.last_name || ''}`.trim() || t('defaultInstructor');
  const levelLabel = ['beginner', 'intermediate', 'advanced'].includes(course.level) ? t(`level_${course.level}`) : t('level_all');
  const rating = Number(course.avgRating || 0);
  const reviewCount = Number(course._count?.reviews || 0);
  const studentCount = Number(course._count?.purchases || 0);
  const hours = Number(course.estimated_hours || 0);
  const courseLanguage = (() => {
    try { return new Intl.DisplayNames([locale], { type: 'language' }).of(course.language || 'en'); } catch { return course.language; }
  })();
  const price = (amount: unknown) => format.number(Number(amount), 'etb');
  const instructorRating = Number(course.instructor?.avg_rating || course.instructor?.rating || 0);
  const totalLessons = course.lessons?.length || 0;
  // Only a lesson marked as a free preview is offered as the preview (not a locked first lesson).
  const freePreviewLesson = course.lessons?.find((l: any) => l.is_free_preview) ?? null;

  // Group lessons by section
  const sections = course.sections || [];
  const lessonsBySection: Record<string, any[]> = {};
  const unsectionedLessons: any[] = [];

  const knownSections = new Set(sections.map((s: any) => s.id));
  (course.lessons || []).forEach((lesson: any) => {
    if (lesson.section_id && knownSections.has(lesson.section_id)) {
      if (!lessonsBySection[lesson.section_id]) lessonsBySection[lesson.section_id] = [];
      lessonsBySection[lesson.section_id].push(lesson);
    } else {
      unsectionedLessons.push(lesson);
    }
  });
  // Lessons outside any section are listed after the sections, as the player shows them.
  const outlineSections: any[] =
    sections.length > 0 && unsectionedLessons.length > 0
      ? [...sections, { id: '__other', title: t('otherLessons'), other: true }]
      : sections;
  if (outlineSections !== sections) lessonsBySection.__other = unsectionedLessons;

  return (
    <main style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Navbar />

      {/* ══════════════════════════════════════════════════════════════════
          FIGMA PINE GREEN HERO BANNER (Full-Bleed Deep Pine Header)
          ══════════════════════════════════════════════════════════════════ */}
      <section style={{
        background: 'linear-gradient(135deg, var(--pine-dark) 0%, var(--pine-deep) 100%)',
        color: '#ffffff',
        paddingTop: '90px',
        paddingBottom: '3.5rem',
        position: 'relative',
        borderBottom: '1px solid var(--border-subtle)',
      }}>
        <div className="container">
          <div className="course-page-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 360px', gap: '3rem', alignItems: 'start' }}>
            
            {/* Left Hero Details */}
            <div>
              {/* Breadcrumb */}
              <nav aria-label={t('breadcrumb')} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', color: '#cbd5e1', marginBottom: '1.25rem' }}>
                <Link href="/" style={{ color: '#cbd5e1', textDecoration: 'none' }}>{t('home')}</Link>
                <span aria-hidden="true">/</span>
                <Link href="/courses" style={{ color: '#cbd5e1', textDecoration: 'none' }}>{t('courses')}</Link>
                <span aria-hidden="true">/</span>
                <span aria-current="page" style={{ color: '#fde047', fontWeight: 600 }}>{course.category?.name || levelLabel}</span>
              </nav>

              {/* Course Title */}
              <h1 style={{
                fontFamily: 'Outfit, sans-serif',
                fontWeight: 800,
                fontSize: 'clamp(2rem, 3.5vw, 2.75rem)',
                lineHeight: 1.2,
                color: '#ffffff',
                marginBottom: '1rem',
                letterSpacing: '-0.02em',
              }}>
                {course.title}
              </h1>

              {/* Subtitle / Short Description */}
              <p style={{
                color: 'rgba(255,255,255,0.85)',
                fontSize: '1.05rem',
                lineHeight: 1.6,
                marginBottom: '1.5rem',
                maxWidth: 680,
              }}>
                {course.description}
              </p>

              {/* Badges & Rating Summary */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', fontSize: '0.88rem', marginBottom: '1.25rem' }}>
                {/* Level Pill */}
                <span style={{
                  background: 'rgba(255,255,255,0.12)',
                  border: '1px solid rgba(255,255,255,0.22)',
                  color: '#ffffff',
                  padding: '0.25rem 0.85rem',
                  borderRadius: 999,
                  fontWeight: 700,
                  fontSize: '0.75rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}>
                  {levelLabel}
                </span>

                {/* Rating */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#fbbf24', fontWeight: 700 }}>
                  <span className="sr-only">{rating > 0 ? t('ratingLabel', { rating, reviews: reviewCount }) : t('newCourse')}</span>
                  <span aria-hidden="true">{rating > 0 ? format.number(rating, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : t('newCourse')}</span>
                  <div aria-hidden="true" style={{ display: 'flex', gap: 2 }}>
                    {[1, 2, 3, 4, 5].map(i => (
                      <Star
                        key={i}
                        size={14}
                        fill={course.avgRating && i <= Math.round(Number(course.avgRating)) ? '#fbbf24' : 'none'}
                        color="#fbbf24"
                      />
                    ))}
                  </div>
                  <span aria-hidden="true" style={{ color: 'rgba(255,255,255,0.8)', fontWeight: 400, fontSize: '0.82rem' }}>
                    {t('reviewCount', { count: reviewCount })}
                  </span>
                </div>

                {/* Student Count */}
                <div style={{ color: 'rgba(255,255,255,0.8)', display: studentCount > 0 ? 'flex' : 'none', alignItems: 'center', gap: '0.35rem' }}>
                  <Users size={15} color="#86efac" aria-hidden="true" />
                  <span>{t('studentsEnrolled', { count: studentCount })}</span>
                </div>
              </div>

              {/* Instructor & Metadata */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap', fontSize: '0.85rem', color: 'rgba(255,255,255,0.75)' }}>
                <div>
                  {t.rich('createdBy', { name: instructorName, link: (chunks) => <Link href={`/instructors/${course.instructor?.id || ''}`} style={{ color: '#fde047', fontWeight: 600, textDecoration: 'none' }}>{chunks}</Link> })}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Globe size={14} color="#cbd5e1" aria-hidden="true" />
                  <span>{courseLanguage}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Clock size={14} color="#cbd5e1" aria-hidden="true" />
                  <span>{hours > 0 ? t('lessonsAndHours', { lessons: totalLessons, hours }) : t('lessonCount', { count: totalLessons })}</span>
                </div>
              </div>

            </div>

            {/* Empty space placeholder for overlapping right sticky card */}
            <div style={{ minHeight: 10 }} />

          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════
          MAIN BODY LAYOUT (2 Columns + Sticky Udemy Card)
          ══════════════════════════════════════════════════════════════════ */}
      <section style={{ padding: '2.5rem 0 5rem', flex: 1 }}>
        <div className="container">
          <div className="course-page-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 360px', gap: '3rem', position: 'relative' }}>

            {/* LEFT COLUMN — Course Detailed Info */}
            <div style={{ minWidth: 0 }}>
              
              {/* Draft or archived: say who sees this page (docs/COURSE_FLOW.md) */}
              {course.status && course.status !== 'published' && (
                <div role="note" style={{ background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(180,83,9,0.35)', borderRadius: 10, padding: '0.85rem 1.25rem', color: 'var(--text-primary)', marginBottom: '1.5rem', fontSize: '0.92rem' }}>
                  {course.status === 'draft'
                    ? t('draftNotice')
                    : isOwnerOrAdmin ? t('archivedNoticeOwner') : t('archivedNotice')}
                </div>
              )}

              {/* Error Notice */}
              {error && (
                <div role="alert" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 10, padding: '0.85rem 1.25rem', color: 'var(--text-primary)', marginBottom: '2rem', fontSize: '0.9rem' }}>
                  {error}
                </div>
              )}

              {/* What You'll Learn Card */}
              {course.learning_objectives?.length > 0 && (
<div className="card" style={{ padding: '2rem', marginBottom: '2.5rem', background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 24, boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                <h2 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: '1.35rem', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
                  <Sparkles size={20} color="var(--accent)" aria-hidden="true" /> {t('whatYouLearn')}
                </h2>
                
                <div className="course-page-two-col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem 1.5rem' }}>
                  {(course.learning_objectives as string[]).map((item: string, idx: number) => (
                    <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem', fontSize: '0.92rem', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
                      <CheckCircle2 size={18} color="var(--accent)" aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>
)}

              {/* Course Content / Accordion */}
              <div style={{ marginBottom: '3rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '1rem' }}>
                  <div>
                    <h2 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 700, fontSize: '1.4rem' }}>
                      {t('content')}
                    </h2>
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                      {sections.length > 0 ? t('sectionsAndLessons', { sections: sections.length, lessons: totalLessons }) : t('lessonCount', { count: totalLessons })}
                    </p>
                  </div>

                  {sections.length > 0 && (
                    <button
                      onClick={() => {
                        const allOpen = Object.values(openSections).every(Boolean);
                        const nextState: Record<string, boolean> = {};
                        sections.forEach((sec: any) => { nextState[sec.id] = !allOpen; });
                        setOpenSections(nextState);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--accent-text)',
                        fontWeight: 700,
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                      }}
                    >
                      {Object.values(openSections).every(Boolean) ? t('collapseAll') : t('expandAll')}
                    </button>
                  )}
                </div>

                {!totalLessons ? (
                  <div className="card" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                    {t('noLessons')}
                  </div>
                ) : sections.length > 0 ? (
                  /* Render Sections Accordion */
                  <div style={{ border: '1px solid var(--card-border)', borderRadius: 12, overflow: 'hidden' }}>
                    {outlineSections.map((section: any, idx: number) => {
                      const secLessons = lessonsBySection[section.id] || [];
                      const isOpen = openSections[section.id] ?? true;
                      return (
                        <div key={section.id} style={{ borderBottom: idx < outlineSections.length - 1 ? '1px solid var(--card-border)' : 'none' }}>
                          {/* Section Header */}
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-controls={`section-${section.id}`}
                            onClick={() => toggleSection(section.id)}
                            style={{
                              width: '100%',
                              padding: '1rem 1.25rem',
                              background: 'var(--bg-secondary)',
                              border: 'none',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              cursor: 'pointer',
                              textAlign: 'start',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                              {isOpen ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
                              <span style={{ fontWeight: 700, fontSize: '0.98rem', color: 'var(--text-primary)' }}>
                                {section.other ? section.title : t('sectionTitle', { n: idx + 1, title: section.title })}
                              </span>
                            </div>
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                              {t('lessonCount', { count: secLessons.length })}
                            </span>
                          </button>

                          {/* Section Lessons */}
                          {isOpen && (
                            <div id={`section-${section.id}`} style={{ background: 'var(--bg-primary)' }}>
                              {secLessons.map((l: any, lIdx: number) => {
                                const isUnlocked = purchased || isOwnerOrAdmin || l.is_free_preview;
                                return (
                                  <div
                                    key={l.id}
                                    onClick={() => isUnlocked && handlePlayLesson(l)}
                                    role={isUnlocked ? 'button' : undefined}
                                    tabIndex={isUnlocked ? 0 : undefined}
                                    aria-label={isUnlocked ? t('playLesson', { title: l.title }) : undefined}
                                    onKeyDown={(e) => { if (isUnlocked && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); handlePlayLesson(l); } }}
                                    style={{
                                      padding: '0.85rem 1.25rem 0.85rem 2.75rem',
                                      borderTop: '1px solid var(--card-border)',
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      cursor: isUnlocked ? 'pointer' : 'default',
                                      transition: 'background 0.15s ease',
                                    }}
                                    className="lesson-item-hover"
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                      {isUnlocked ? (
                                        <Play size={15} color="#16a34a" fill="#16a34a" aria-hidden="true" />
                                      ) : (
                                        <Lock size={15} color="#8d9196" aria-label={t('locked')} />
                                      )}
                                      <div>
                                        <div style={{ fontSize: '0.9rem', fontWeight: 600, color: isUnlocked ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                                          {lIdx + 1}. {l.title}
                                        </div>
                                        {l.description && (
                                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                                            {l.description}
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                      {l.is_free_preview && !purchased && !isOwnerOrAdmin && (
                                        <span className="badge badge-accent" style={{ fontSize: '0.7rem' }}>
                                          {t('preview')}
                                        </span>
                                      )}
                                      {l.duration_s && (
                                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                          {formatDuration(l.duration_s)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  /* Flat Lesson List if no sections */
                  <div style={{ border: '1px solid var(--card-border)', borderRadius: 12, overflow: 'hidden' }}>
                    {unsectionedLessons.map((l: any, idx: number) => {
                      const isUnlocked = purchased || isOwnerOrAdmin || l.is_free_preview;
                      return (
                        <div
                          key={l.id}
                          onClick={() => isUnlocked && handlePlayLesson(l)}
                          role={isUnlocked ? 'button' : undefined}
                          tabIndex={isUnlocked ? 0 : undefined}
                          aria-label={isUnlocked ? t('playLesson', { title: l.title }) : undefined}
                          onKeyDown={(e) => { if (isUnlocked && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); handlePlayLesson(l); } }}
                          style={{
                            padding: '1rem 1.25rem',
                            borderBottom: idx < unsectionedLessons.length - 1 ? '1px solid var(--card-border)' : 'none',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            cursor: isUnlocked ? 'pointer' : 'default',
                            background: 'var(--bg-primary)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            {isUnlocked ? (
                              <Play size={16} color="#16a34a" fill="#16a34a" aria-hidden="true" />
                            ) : (
                              <Lock size={16} color="#8d9196" aria-label={t('locked')} />
                            )}
                            <div>
                              <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>
                                {idx + 1}. {l.title}
                              </div>
                              {l.description && (
                                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>{l.description}</div>
                              )}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            {l.is_free_preview && !purchased && !isOwnerOrAdmin && (
                              <span className="badge badge-accent" style={{ fontSize: '0.7rem' }}>{t('preview')}</span>
                            )}
                            {l.duration_s && (
                              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{formatDuration(l.duration_s)}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Requirements & Description */}
              <div style={{ marginBottom: '3rem' }}>
                {course.prerequisites?.length > 0 && (
<>
<h2 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 700, fontSize: '1.4rem', marginBottom: '1rem' }}>
                  {t('requirements')}
                </h2>
                <ul style={{ paddingInlineStart: '1.25rem', color: 'var(--text-secondary)', lineHeight: 1.8, fontSize: '0.95rem', marginBottom: '2.5rem' }}>
                  {(course.prerequisites as string[]).map((req: string, i: number) => (
                    <li key={i}>{req}</li>
                  ))}
                </ul>
</>
)}

                <h2 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 700, fontSize: '1.4rem', marginBottom: '1rem' }}>
                  {t('description')}
                </h2>
                <div style={{ color: 'var(--text-secondary)', lineHeight: 1.8, fontSize: '0.95rem', whiteSpace: 'pre-line' }}>
                  {course.description}
                </div>
              </div>

              {/* Instructor Bio Card */}
              <div className="card" style={{ padding: '2rem', marginBottom: '3rem', borderRadius: 24, background: 'var(--card-bg)', border: '1px solid var(--card-border)', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                <h2 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: '1.35rem', marginBottom: '1.25rem', color: 'var(--text-primary)' }}>
                  {t('meetInstructor')}
                </h2>

                <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div style={{
                    width: 80, height: 80, borderRadius: '50%', overflow: 'hidden',
                    background: 'linear-gradient(135deg, #0c3b2e, #15805a)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '1.75rem', fontWeight: 800, color: '#ffffff', flexShrink: 0,
                  }}>
                    {instructorUser.image ? (
                      <img src={instructorUser.image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <span aria-hidden="true">{instructorName[0] || '?'}</span>
                    )}
                  </div>

                  <div style={{ flex: 1, minWidth: 200 }}>
                    <Link href={`/instructors/${course.instructor?.id || ''}`} style={{ textDecoration: 'none', color: 'var(--text-primary)' }}>
                      <h3 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: 2 }}>{instructorName}</h3>
                    </Link>
                    <p style={{ color: 'var(--accent-text)', fontSize: '0.88rem', fontWeight: 600, marginBottom: '0.75rem' }}>
                      {course.instructor?.headline}
                    </p>

                    <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                      {instructorRating > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Star size={14} fill="#fbbf24" color="#fbbf24" aria-hidden="true" />
                          <span>{t('instructorRating', { rating: instructorRating })}</span>
                        </div>
                      )}
                      {Number(course.instructor?.total_students) > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Users size={14} color="#16a34a" aria-hidden="true" />
                          <span>{t('instructorStudents', { count: Number(course.instructor.total_students) })}</span>
                        </div>
                      )}
                      {course.instructor?.courses?.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <BookOpen size={14} color="#8d9196" aria-hidden="true" />
                          <span>{t('instructorCourses', { count: course.instructor.courses.length })}</span>
                        </div>
                      )}
                    </div>

                    <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.65 }}>
                      {course.instructor?.bio}
                    </p>
                  </div>
                </div>
              </div>

              {/* Student Reviews Section */}
              <div style={{ marginTop: '3rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                  <h2 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 700, fontSize: '1.4rem', margin: 0 }}>
                    {t('reviews')}
                  </h2>
                  {!showReviewForm && !userHasReviewed && (
                    <button
                      onClick={() => setShowReviewForm(true)}
                      style={{
                        padding: '0.6rem 1.25rem',
                        borderRadius: 999,
                        background: 'var(--pine-light)',
                        border: '1px solid rgba(12, 59, 46, 0.25)',
                        color: 'var(--pine-deep)',
                        fontWeight: 700,
                        fontSize: '0.88rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                        transition: 'all 0.2s ease',
                      }}
                    >
                      <Star size={15} fill="var(--pine-deep)" color="var(--pine-deep)" aria-hidden="true" />
                      {t('writeReview')}
                    </button>
                  )}
                </div>
                
                {course?.id && (
                  <>
                    {showReviewForm ? (
                      <ReviewForm
                        courseId={course.id}
                        onSuccess={() => {
                          setShowReviewForm(false);
                          setUserHasReviewed(true);
                          fetchCourse();
                        }}
                        onCancel={() => setShowReviewForm(false)}
                      />
                    ) : (
                      <>
                        <ReviewStats courseId={course.id} />
                        <ReviewList
                          courseId={course.id}
                          showWriteReview={true}
                          onWriteReview={() => setShowReviewForm(true)}
                          userHasReviewed={userHasReviewed}
                        />
                      </>
                    )}
                  </>
                )}
              </div>

            </div>

            {/* RIGHT COLUMN — Floating Sticky Udemy Sidebar Card */}
            <div className="course-page-aside">
              <div className="card course-page-card" style={{
                position: 'sticky',
                top: '95px',
                marginTop: '-210px', // Pull up into top dark banner like Udemy!
                zIndex: 30,
                padding: '0',
                borderRadius: 20,
                overflow: 'hidden',
                boxShadow: '0 16px 48px rgba(0,0,0,0.25)',
                border: '1px solid var(--card-border)',
                background: 'var(--card-bg)',
              }}>
                
                {/* Course Thumbnail / Video Preview Box */}
                <div
                  onClick={() => freePreviewLesson && handlePlayLesson(freePreviewLesson)}
                  role={freePreviewLesson ? 'button' : undefined}
                  tabIndex={freePreviewLesson ? 0 : undefined}
                  onKeyDown={(e) => { if (freePreviewLesson && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); handlePlayLesson(freePreviewLesson); } }}
                  style={{
                    position: 'relative',
                    height: 200,
                    background: '#0c3b2e',
                    cursor: freePreviewLesson ? 'pointer' : 'default',
                    overflow: 'hidden',
                  }}
                >
                  <img
                    src={course.thumbnail_url || course.thumbnail || '/assets/course-icon.png'}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = '/assets/course-icon.png';
                    }}
                    alt=""
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                  {freePreviewLesson && <div style={{
                    position: 'absolute', inset: 0,
                    background: 'rgba(0,0,0,0.45)',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8,
                  }}>
                    <div style={{
                      width: 56, height: 56, borderRadius: '50%',
                      background: 'rgba(255,255,255,0.95)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
                    }}>
                      <Play size={24} color="#0c3b2e" fill="#0c3b2e" aria-hidden="true" style={{ marginInlineStart: 3 }} />
                    </div>
                    <span style={{ color: '#ffffff', fontWeight: 700, fontSize: '0.85rem', textShadow: '0 2px 4px rgba(0,0,0,0.6)' }}>
                      {t('previewCourse')}
                    </span>
                  </div>}
                </div>

                {/* Pricing & CTA Card Body */}
                <div style={{ padding: '1.75rem' }}>
                  
                  {/* Price */}
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem', marginBottom: '1.25rem' }}>
                    <span style={{ fontSize: '2.2rem', fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'Outfit, sans-serif' }}>
                      {Number(course.price) === 0
                        ? t('free')
                        : price(coupon?.amount ?? course.price)}
                    </span>
                    {/* Only a real, applied discount is shown as a struck-through price. */}
                    {coupon && Number(coupon.discount ?? 0) > 0 && (
                      <span style={{ textDecoration: 'line-through', color: 'var(--text-secondary)', fontSize: '1rem' }}>
                        <span className="sr-only">{t('originalPrice')} </span>{price(course.price)}
                      </span>
                    )}
                  </div>

                  {/* Main Action Button */}
                  {isOwnerOrAdmin ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.5rem' }}>
                      <div style={{ background: 'rgba(12,59,46,0.12)', border: '1px solid rgba(12,59,46,0.3)', borderRadius: 999, padding: '0.6rem', color: 'var(--accent-text)', textAlign: 'center', fontWeight: 700, fontSize: '0.88rem' }}>
                        {t('ownerAccess')}
                      </div>
                      <button
                        onClick={() => router.push(`/instructor/courses/${course.id}`)}
                        className="btn-primary"
                        style={{ width: '100%', padding: '0.9rem', fontSize: '0.95rem' }}
                      >
                        {t('manageCourse')}
                      </button>
                      {totalLessons > 0 && (
                        <a href={`/courses/${slug}/learn`} className="btn-secondary" style={{ width: '100%', padding: '0.8rem', fontSize: '0.92rem', display: 'block', textAlign: 'center', textDecoration: 'none' }}>
                          {t('openPlayer')}
                        </a>
                      )}
                    </div>
                  ) : purchased ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.5rem' }}>
                      <div style={{ background: 'rgba(12,59,46,0.12)', border: '1px solid rgba(12,59,46,0.3)', borderRadius: 999, padding: '0.6rem', color: 'var(--accent-text)', textAlign: 'center', fontWeight: 700, fontSize: '0.88rem' }}>
                        {t('enrolled')}
                      </div>
                      <a
                        href={`/courses/${slug}/learn`}
                        className="btn-primary"
                        style={{ width: '100%', padding: '0.9rem', fontSize: '0.95rem', display: 'block', textAlign: 'center', textDecoration: 'none' }}
                      >
                        {t('goToPlayer')}
                      </a>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.5rem' }}>
                      {Number(course.price) > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <input
                              aria-label={t('couponCode')}
                              value={couponInput}
                              onChange={(e) => {
                                setCouponInput(e.target.value);
                                setCoupon(null);
                                setCouponError('');
                              }}
                              placeholder={t('couponCode')}
                              maxLength={40}
                              style={{
                                flex: 1,
                                padding: '0.6rem 0.8rem',
                                borderRadius: 10,
                                border: '1px solid var(--card-border)',
                                background: 'var(--bg-secondary)',
                                color: 'var(--text-primary)',
                              }}
                            />
                            <button
                              type="button"
                              onClick={handleApplyCoupon}
                              disabled={checkingCoupon || !couponInput.trim()}
                              style={{
                                padding: '0.6rem 0.9rem',
                                borderRadius: 10,
                                border: '1px solid var(--card-border)',
                                background: 'transparent',
                                color: 'var(--text-primary)',
                                cursor: 'pointer',
                              }}
                            >
                              {checkingCoupon ? t('checking') : t('apply')}
                            </button>
                          </div>
                          {coupon && (
                            <span role="status" style={{ fontSize: '0.82rem', color: 'var(--accent-text)' }}>
                              {t('couponApplied', { code: coupon.code, discount: price(coupon.discount ?? 0) })}
                            </span>
                          )}
                          {couponError && (
                            <span role="alert" style={{ fontSize: '0.82rem', color: '#dc2626' }}>
                              {couponError}
                            </span>
                          )}
                        </div>
                      )}
                      <button
                        onClick={handleEnroll}
                        disabled={buying}
                        className="btn-primary"
                        style={{ width: '100%', padding: '0.9rem', fontSize: '1rem', fontWeight: 700 }}
                      >
                        {buying ? t('processing') : Number(course.price) === 0 ? t('enrollFree') : t('enrollNow')}
                      </button>

                      <button
                        type="button"
                        onClick={handleToggleWishlist}
                        disabled={togglingWishlist}
                        aria-pressed={wishlisted}
                        style={{
                          width: '100%',
                          padding: '0.75rem',
                          fontSize: '0.88rem',
                          fontWeight: 600,
                          borderRadius: 999,
                          background: wishlisted ? 'rgba(244,63,94,0.1)' : 'var(--bg-surface)',
                          border: wishlisted ? '1px solid rgba(244,63,94,0.35)' : '1px solid var(--card-border)',
                          color: wishlisted ? '#f43f5e' : 'var(--text-primary)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '0.5rem',
                          transition: 'all 0.2s ease',
                        }}
                      >
                        <Heart size={16} fill={wishlisted ? '#f43f5e' : 'none'} color={wishlisted ? '#f43f5e' : 'currentColor'} aria-hidden="true" />
                        <span>{wishlisted ? t('inWishlist') : t('addToWishlist')}</span>
                      </button>
                    </div>
                  )}

                  

                  {/* Course Includes Checklist */}
                  <div style={{ borderTop: '1px solid var(--card-border)', paddingTop: '1.25rem' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: '0.85rem' }}>
                      {t('includes')}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                        <Clock size={15} color="#16a34a" aria-hidden="true" />
                        <span>{hours > 0 ? t('includesHours', { hours }) : t('includesVideo')}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                        <FileText size={15} color="#16a34a" aria-hidden="true" />
                        <span>{t('includesLessons', { count: totalLessons })}</span>
                      </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                        <Award size={15} color="#16a34a" aria-hidden="true" />
                        <span>{t('includesCertificate')}</span>
                      </div>
                    </div>
                  </div>

                </div>

              </div>
            </div>

          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════
          VIDEO PLAYER MODAL (for Free Preview or Lesson Play)
          ══════════════════════════════════════════════════════════════════ */}
      <Dialog
        open={showVideoModal && !!activeLesson}
        onClose={() => { setShowVideoModal(false); setActiveLesson(null); setVideoUrl(null); }}
        title={activeLesson?.title ?? ''}
        dark
      >
        <div style={{ background: '#000000', minHeight: 320 }}>
          {loadingVideo ? (
            <p role="status" style={{ color: '#cbd5e1', fontSize: '0.9rem', padding: '3rem', textAlign: 'center' }}>{t('loadingLesson')}</p>
          ) : videoUrl && activeLesson ? (
            <LessonMedia
              lessonId={uuidToString(activeLesson.id)}
              url={videoUrl}
              contentType={contentType || 'video'}
              title={activeLesson.title}
              autoPlay
            />
          ) : (
            <p role="alert" style={{ color: '#fca5a5', padding: '3rem', textAlign: 'center' }}>{t('lessonLoadFailed')}</p>
          )}
        </div>
      </Dialog>

      <Footer />
    </main>
  );
}
