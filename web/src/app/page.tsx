/**
 * Home page — Server Component
 *
 * Static sections render at build time (no JS shipped).
 * Dynamic sections (HeroSection, NewsletterSection) are client components.
 * FeaturedCoursesSection fetches real courses from the API with ISR (5 min TTL).
 */
import React, { Suspense } from 'react';
import PageTemplate from '@/components/PageTemplate';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import Highlight from '@/components/Highlight';
import {
  Video, UserCheck, Wallet,
  Code, TrendingUp, Camera, Music,
  BookOpen, Globe, GraduationCap, Sparkles,
} from 'lucide-react';

import { HeroSection } from './_components/home/HeroSection';
import { FeaturedCoursesSection, FeaturedCoursesSkeleton } from './_components/home/FeaturedCoursesSection';
import { NewsletterSection } from './_components/home/NewsletterSection';

// ── SEO metadata ──────────────────────────────────────────────────────────────
export async function generateMetadata() {
  const t = await getTranslations('home');
  return { title: t('metaTitle'), description: t('metaDescription') };
}


// ── Data fetch (server-side, cached 5 min via ISR) ────────────────────────────
async function getFeaturedCourses() {
  try {
    // In Docker: backend service is at http://backend:3000
    // In local dev: falls back to NEXT_PUBLIC_API_URL
    const baseUrl =
      process.env.API_INTERNAL_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      'http://localhost:3000';

    const res = await fetch(`${baseUrl}/api/courses?limit=6&sort=popular`, {
      next: { revalidate: 300 }, // ISR: re-fetch every 5 minutes
    });
    if (!res.ok) return [];
    const json = await res.json();
    return json.data ?? [];
  } catch {
    return []; // graceful fallback if API is unreachable during build
  }
}

// ── Static section data ───────────────────────────────────────────────────────

const categories = [
  { id: 'tech', label: 'catTech', image: '/assets/dev.jfif', icon: <Code size={20} aria-hidden="true" />, href: '/courses?category=tech' },
  { id: 'lang', label: 'catLang', image: '/assets/language.jfif', icon: <Globe size={20} aria-hidden="true" />, href: '/courses?category=lang' },
  { id: 'exams', label: 'catExams', image: '/assets/exam.jpg', icon: <GraduationCap size={20} aria-hidden="true" />, href: '/courses?category=exams' },
  { id: 'business', label: 'catBusiness', image: '/assets/finance.jpg', icon: <TrendingUp size={20} aria-hidden="true" />, href: '/courses?category=business' },
  { id: 'design', label: 'catDesign', image: '/assets/ui.jpg', icon: <Camera size={20} aria-hidden="true" />, href: '/courses?category=design' },
  { id: 'music', label: 'catMusic', image: '/assets/music.jfif', icon: <Music size={20} aria-hidden="true" />, href: '/courses?category=music' },
];

const howItWorks = [
  { icon: <BookOpen size={28} aria-hidden="true" />, key: 'browse' },
  { icon: <Wallet size={28} aria-hidden="true" />, key: 'pay' },
  { icon: <Video size={28} aria-hidden="true" />, key: 'learn' },
  { icon: <UserCheck size={28} aria-hidden="true" />, key: 'certify' },
];

const stats = [
  { label: 'statCourses', value: 5000 },
  { label: 'statInstructors', value: 300 },
  { label: 'statStudents', value: 50000 },
  { label: 'statCertificates', value: 12000 },
];

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function HomePage() {
  const featuredCourses = await getFeaturedCourses();
  const t = await getTranslations('home');

  return (
    <PageTemplate fullWidth={true}>

      {/* 1. Hero — client component (search input) */}
      <HeroSection />

      {/* 2. Stats bar */}
      <section style={{ padding: '2.5rem 0', background: 'var(--bg-surface)', borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)' }}>
        <div className="container">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '1.5rem', textAlign: 'center' }}>
            {stats.map(({ label, value }) => (
              <div key={label}>
                <div style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: 'clamp(1.6rem, 3vw, 2.2rem)', color: 'var(--accent-text)' }}>{t('statValue', { value })}</div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: 4 }}>{t(label)}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Category browse */}
      <section style={{ padding: '4rem 0', width: '100%' }}>
        <div style={{ padding: '0 clamp(1.5rem, 3.5vw, 4rem)', width: '100%', boxSizing: 'border-box' }}>
          <h2 style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, fontSize: 'clamp(1.6rem, 3vw, 2.2rem)', color: 'var(--text-primary)', marginBottom: '2rem' }}>
            {t.rich('categoriesTitle', { hl: (chunks) => <Highlight>{chunks}</Highlight> })}
          </h2>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: '1.25rem',
            width: '100%',
          }}>
            {categories.map(({ id, label, image, icon, href }) => (
              <Link key={id} href={href} style={{ textDecoration: 'none', color: 'inherit' }}>
                <div className="card card-hover" style={{
                  padding: 0,
                  overflow: 'hidden',
                  border: '1px solid var(--card-border)',
                  borderRadius: 16,
                  background: 'var(--card-bg)',
                  display: 'flex',
                  flexDirection: 'column',
                  height: '100%',
                }}>
                  {/* Category Image */}
                  <div style={{
                    width: '100%',
                    height: 125,
                    position: 'relative',
                    overflow: 'hidden',
                    background: 'rgba(12, 59, 46, 0.08)',
                  }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={image}
                      alt=""
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                      }}
                    />
                    <div style={{
                      position: 'absolute',
                      top: 8,
                      insetInlineEnd: 8,
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      background: 'rgba(255, 255, 255, 0.92)',
                      backdropFilter: 'blur(4px)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#0c3b2e',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.18)',
                    }}>
                      {icon}
                    </div>
                  </div>

                  {/* Category Title */}
                  <div style={{ padding: '0.85rem 0.75rem', textAlign: 'center', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>
                      {t(label)}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Featured courses — real API data with Suspense skeleton */}
      <Suspense fallback={<FeaturedCoursesSkeleton />}>
        <FeaturedCoursesSection courses={featuredCourses} />
      </Suspense>

      {/* 5. How it works */}
      <section style={{ padding: '5.5rem 0', background: 'var(--bg-surface)' }}>
        <div style={{ width: '100%', padding: '0 clamp(1.5rem, 3.5vw, 4rem)', boxSizing: 'border-box' }}>
          <div style={{ textAlign: 'center', marginBottom: '3.5rem' }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              background: 'rgba(253, 224, 71, 0.12)', border: '1px solid rgba(253, 224, 71, 0.25)',
              borderRadius: 999, padding: '0.35rem 1rem', fontSize: '0.75rem',
              fontWeight: 800, color: 'var(--highlight-text)', letterSpacing: '0.15em', textTransform: 'uppercase',
              marginBottom: '1rem',
            }}>
              <Sparkles size={14} aria-hidden="true" /> {t('journeyBadge')}
            </div>
            <h2 style={{
              fontFamily: 'Outfit, sans-serif', fontWeight: 800,
              fontSize: 'clamp(1.8rem, 3.5vw, 2.5rem)', color: 'var(--text-primary)',
              lineHeight: 1.2, letterSpacing: '-0.02em', margin: '0 auto 0.75rem',
            }}>
              {t.rich('howTitle', { hl: (chunks) => <Highlight>{chunks}</Highlight> })}
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', maxWidth: 580, margin: '0 auto', lineHeight: 1.6 }}>
              {t('howSubtitle')}
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1.75rem' }}>
            {howItWorks.map(({ icon, key }, i) => (
              <div
                key={key}
                className="card"
                style={{
                  background: 'var(--card-bg)',
                  border: '1px solid var(--card-border)',
                  borderRadius: 22,
                  padding: '2rem 1.6rem',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  position: 'relative',
                  overflow: 'hidden',
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.08)',
                }}
              >
                {/* Subtle top-right step watermark */}
                <div aria-hidden="true" style={{
                  position: 'absolute', top: 12, insetInlineEnd: 18,
                  fontSize: '3.2rem', fontWeight: 900,
                  fontFamily: 'Outfit, sans-serif',
                  color: 'rgba(255, 255, 255, 0.04)',
                  lineHeight: 1, pointerEvents: 'none',
                  userSelect: 'none',
                }}>
                  0{i + 1}
                </div>

                {/* Top row: Icon container + Step pill */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginBottom: '1.5rem' }}>
                  <div style={{
                    width: 54, height: 54, borderRadius: 16,
                    background: 'linear-gradient(135deg, #0c3b2e 0%, #15805a 100%)',
                    border: '1px solid rgba(253, 224, 71, 0.35)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: '#fde047',
                    boxShadow: '0 6px 16px rgba(12, 59, 46, 0.35)',
                  }}>
                    {icon}
                  </div>

                  <span style={{
                    background: 'rgba(253, 224, 71, 0.12)',
                    color: 'var(--highlight-text)',
                    border: '1px solid rgba(253, 224, 71, 0.25)',
                    borderRadius: 999,
                    padding: '0.25rem 0.75rem',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                  }}>
                    {t('step', { n: i + 1 })}
                  </span>
                </div>

                {/* Step title */}
                <h3 style={{
                  fontFamily: 'Outfit, sans-serif',
                  fontWeight: 800,
                  fontSize: '1.2rem',
                  color: 'var(--text-primary)',
                  marginBottom: '0.65rem',
                  lineHeight: 1.3,
                }}>
                  {t(`${key}Title`)}
                </h3>

                {/* Step description */}
                <p style={{
                  fontSize: '0.88rem',
                  color: 'var(--text-secondary)',
                  lineHeight: 1.6,
                  margin: 0,
                }}>
                  {t(`${key}Desc`)}
                </p>

                {/* Bottom progress indicator bar */}
                <div aria-hidden="true" style={{
                  width: '100%', height: 3,
                  background: 'rgba(255, 255, 255, 0.05)',
                  borderRadius: 999,
                  marginTop: '1.75rem',
                  overflow: 'hidden',
                }}>
                  <div style={{
                    width: `${(i + 1) * 25}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #0c3b2e, #fde047)',
                    borderRadius: 999,
                  }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Newsletter — client component */}
      <NewsletterSection />

    </PageTemplate>
  );
}
