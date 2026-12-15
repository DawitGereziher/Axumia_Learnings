'use client';

import React, {
  useEffect, useRef, useState, useCallback, useMemo,
} from 'react';
import { useAuth } from '@/context/AuthContext';
import { authFetch, isEmbedded } from '@/lib/auth';
import PackagePlayer from '@/components/PackagePlayer';
import {
  coursesApi,
  downloadCertificatePdf,
  type CourseProgress,
  type CourseLesson,
  type LessonMaterial,
} from '@/lib/api';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import ProtectedYouTubePlayer from '@/components/ProtectedYouTubePlayer';
import QuizPlayer from '@/components/quiz/QuizPlayer';
import { awardXP } from '@/components/gamification/GamificationWidget';



// ─── Helpers ─────────────────────────────────────────────────────────────────

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

function fmtDuration(s: number | null | undefined) {
  if (!s) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

function fmtFileSize(bytes: number | null) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function materialIcon(type: string) {
  const map: Record<string, string> = {
    pdf: '📄', document: '📝', link: '🔗', zip: '📦', image: '🖼', other: '📎',
  };
  return map[type] || '📎';
}

type TabId = 'overview' | 'notes' | 'materials' | 'quiz';


// ─── Main Component ───────────────────────────────────────────────────────────

export default function CourseLearnPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = React.use(params as any) as { slug: string };
  const { user, isLoading: authLoading } = useAuth();
  const router = useRouter();
  // Inside an LMS frame (/lti/learn) the links back into the catalogue are hidden: those pages
  // refuse to be framed.
  const inLms = usePathname()?.startsWith('/lti/') ?? false;

  // Course + progress state
  const [course, setCourse]           = useState<any>(null);
  const [progress, setProgress]       = useState<CourseProgress | null>(null);
  const [activeLesson, setActiveLesson] = useState<CourseLesson | null>(null);
  const [videoUrl, setVideoUrl]         = useState('');
  const [loadingVideo, setLoadingVideo] = useState(false);
  const [pageError, setPageError]       = useState('');

  // UI state
  const [sidebarOpen, setSidebarOpen]   = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeTab, setActiveTab]       = useState<TabId>('overview');
  const [completionToast, setCompletionToast] = useState('');
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const [autoAdvanceCountdown, setAutoAdvanceCountdown] = useState<number | null>(null);
  const [togglingComplete, setTogglingComplete] = useState(false);
  const nextLessonRef = useRef<CourseLesson | null>(null);

  // Certificate
  const [claimingCert, setClaimingCert] = useState(false);
  const [certResult, setCertResult]     = useState<any>(null);
  const [certReasons, setCertReasons]   = useState<string[]>([]);
  const [upgrading, setUpgrading]       = useState(false);
  const [showCelebrationModal, setShowCelebrationModal] = useState(false);
  const [copiedLink, setCopiedLink]     = useState(false);
  const hasTriggeredCelebration         = useRef(false);

  // Notes (localStorage per lesson)
  const [noteText, setNoteText]         = useState('');
  const [noteSaved, setNoteSaved]       = useState(false);
  const noteSaveTimer                   = useRef<NodeJS.Timeout | null>(null);

  // Materials for active lesson
  const [materials, setMaterials]       = useState<LessonMaterial[]>([]);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [pdfPreviewModalUrl, setPdfPreviewModalUrl] = useState<{ url: string; title: string } | null>(null);

  // Refs for heartbeat / concurrent safety
  const videoRef         = useRef<HTMLVideoElement>(null);
  const heartbeatRef     = useRef<NodeJS.Timeout | null>(null);
  const activeLessonRef  = useRef<CourseLesson | null>(null);
  const progressRef      = useRef<CourseProgress | null>(null);
  const courseRef        = useRef<any>(null);

  useEffect(() => { activeLessonRef.current  = activeLesson; }, [activeLesson]);
  useEffect(() => { progressRef.current      = progress;     }, [progress]);
  useEffect(() => { courseRef.current        = course;       }, [course]);

  // ── Load Note for active lesson from localStorage ──────────────────────────
  useEffect(() => {
    if (!activeLesson?.id) return;
    const saved = localStorage.getItem(`note:${activeLesson.id}`) || '';
    setNoteText(saved);
    setNoteSaved(false);
  }, [activeLesson?.id]);

  // ── Load Materials for active lesson ──────────────────────────────────────
  useEffect(() => {
    if (!activeLesson?.id) { setMaterials([]); return; }
    const ms = (activeLesson as any).materials ?? [];
    setMaterials(ms);
  }, [activeLesson?.id]);

  // ── Initial load ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (authLoading) return;
    // Inside an LMS frame the only way back is a new launch, so pages outside /lti are never opened.
    const embedded = isEmbedded() || window.location.pathname.startsWith('/lti/');
    if (!user) { router.push(embedded ? '/lti/error?code=SESSION_ENDED' : '/login'); return; }

    (async () => {
      try {
        const res  = await fetch(`${API}/api/courses/${slug}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Course not found');
        setCourse(data);
        const courseId = data.id;

        const purchaseRes  = await authFetch(`/api/courses/${courseId}/check-purchase`);
        const purchaseData = await purchaseRes.json();
        if (!purchaseData?.purchased) {
          router.push(embedded ? '/lti/error?code=NOT_LICENSED' : `/courses/${slug}`);
          return;
        }

        const progRes = await authFetch(`/api/courses/${courseId}/progress`);
        if (progRes.ok) {
          const prog: CourseProgress = await progRes.json();
          setProgress(prog);

          const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
          const targetLessonId = urlParams?.get('lesson');
          const matchingLesson = targetLessonId ? prog.lessons?.find(l => l.id === targetLessonId) : null;
          const firstUnfinished = prog.lessons?.find(l => !prog.progressMap[l.id]?.completed);
          const defaultLesson   = matchingLesson || firstUnfinished || prog.lessons?.[0];
          if (defaultLesson) doLoadLesson(defaultLesson, courseId, prog.purchaseId);
        }
      } catch (e: any) {
        setPageError(e.message);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, user, authLoading]);

  // ── Progress helpers ────────────────────────────────────────────────────────
  const refreshProgress = useCallback(async (courseId: string) => {
    const res = await authFetch(`/api/courses/${courseId}/progress`);
    if (res.ok) setProgress(await res.json());
  }, []);

  /** A package saved progress: re-read it, the server completes the lesson when the package says so. */
  const packageProgress = useCallback(() => {
    const cId = courseRef.current?.id;
    if (cId) refreshProgress(cId);
  }, [refreshProgress]);

  const sendProgress = useCallback(async (
    lessonId: string, watched: number, total: number, purchaseId: string,
  ) => {
    try {
      const res = await authFetch(`/api/courses/lessons/${lessonId}/progress`, {
        method: 'POST',
        body: JSON.stringify({
          watchedSeconds: Math.floor(watched),
          totalSeconds:   Math.floor(total),
          purchaseId,
        }),
      });
      if (res.ok) {
        const updated = await res.json();
        if (updated.completed) {
          const cId = courseRef.current?.id;
          await refreshProgress(cId);
          const prev = progressRef.current?.progressMap?.[lessonId];
          if (!prev?.completed) {
            setCompletionToast(`✅ "${activeLessonRef.current?.title}" completed!`);
            setTimeout(() => setCompletionToast(''), 3500);
            // Award XP non-blockingly — gamification is fire-and-forget
            awardXP('lesson_complete', { lesson_id: lessonId, course_id: cId });
          }
        }
      }
    } catch { /* silent */ }
  }, [refreshProgress]);

  const clearHeartbeat = useCallback(() => {
    if (heartbeatRef.current) { clearInterval(heartbeatRef.current); heartbeatRef.current = null; }
  }, []);

  const startHeartbeat = useCallback((lessonId: string, purchaseId: string) => {
    clearHeartbeat();
    heartbeatRef.current = setInterval(() => {
      const vid = videoRef.current;
      if (vid && !vid.paused && !vid.ended && vid.duration > 0) {
        sendProgress(lessonId, vid.currentTime, vid.duration, purchaseId);
      }
    }, 10_000);
  }, [clearHeartbeat, sendProgress]);

  useEffect(() => () => clearHeartbeat(), [clearHeartbeat]);

  // ── Load a lesson ──────────────────────────────────────────────────────────
  const doLoadLesson = useCallback(async (
    lesson: CourseLesson, courseId?: string, purchaseId?: string,
  ) => {
    setActiveLesson(lesson);
    setVideoUrl('');
    setLoadingVideo(true);
    clearHeartbeat();
    setAutoAdvanceCountdown(null);
    setActiveTab('overview');

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('lesson', lesson.id);
      window.history.replaceState({}, '', url.toString());
    }

    const pid = purchaseId || progressRef.current?.purchaseId || '';
    const cid = courseId   || courseRef.current?.id || '';

    // Course packages start through their own launch (PackagePlayer), not a media address.
    if ((lesson.content_type as string) === 'package') {
      setLoadingVideo(false);
      return;
    }

    try {
      const res  = await authFetch(`/api/courses/lessons/${lesson.id}/video-url`);
      const data = await res.json();
      if (res.ok && data.url) {
        setVideoUrl(data.url);
        if (pid) {
          if ((lesson as any).requires_progress === false) {
            await sendProgress(lesson.id, 0, 0, pid);
            refreshProgress(cid);
          } else {
            startHeartbeat(lesson.id, pid);
          }
        }
      }
    } catch { /* silent */ }
    setLoadingVideo(false);
  }, [clearHeartbeat, sendProgress, startHeartbeat, refreshProgress]);

  // ── Notes auto-save ─────────────────────────────────────────────────────────
  const handleNoteChange = (val: string) => {
    setNoteText(val);
    setNoteSaved(false);
    if (noteSaveTimer.current) clearTimeout(noteSaveTimer.current);
    noteSaveTimer.current = setTimeout(() => {
      if (activeLesson?.id) {
        localStorage.setItem(`note:${activeLesson.id}`, val);
        setNoteSaved(true);
        setTimeout(() => setNoteSaved(false), 2000);
      }
    }, 800);
  };

  // ── Material download ───────────────────────────────────────────────────────
  const handleDownload = useCallback(async (mat: LessonMaterial) => {
    setDownloadingId(mat.id);
    try {
      const res  = await authFetch(`/api/courses/materials/${mat.id}/download-url`);
      const data = await res.json();
      if (res.ok && data.url) {
        const a = document.createElement('a');
        a.href     = data.url;
        a.download = data.fileName || mat.title;
        a.target   = '_blank';
        a.rel      = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        alert(data.message || 'Could not fetch download link for this material.');
      }
    } catch {
      alert('Network error while requesting material download.');
    }
    setDownloadingId(null);
  }, []);

  const handlePreviewPdf = useCallback(async (mat: LessonMaterial) => {
    try {
      const res  = await authFetch(`/api/courses/materials/${mat.id}/download-url`);
      const data = await res.json();
      if (res.ok && data.url) {
        setPdfPreviewModalUrl({ url: data.url, title: mat.title });
      } else {
        alert(data.message || 'Could not load PDF document preview.');
      }
    } catch {
      alert('Network error while loading PDF document preview.');
    }
  }, []);

  // ── Certificate ─────────────────────────────────────────────────────────────
  const handleClaimCertificate = async () => {
    if (!course) return;
    setClaimingCert(true); setCertResult(null);
    try {
      const res  = await authFetch(`/api/certificates/courses/${course.id}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        if (Array.isArray(data.reasons)) setCertReasons(data.reasons);
        throw new Error(data.message || 'Could not generate certificate');
      }
      setCertReasons([]);
      setCertResult(data);
    } catch (e: any) {
      setCertResult({ error: e.message });
    }
    setClaimingCert(false);
  };

  const handleDownloadCertificate = async () => {
    if (!certResult?.certificate_number) return;
    try {
      await downloadCertificatePdf(certResult);
    } catch (e: any) {
      alert(e.message);
    }
  };

  // Moves this enrolment to the newest course version, so new lessons count toward completion
  const handleUpgradeVersion = async () => {
    if (!course) return;
    setUpgrading(true);
    try {
      const res = await authFetch(`/api/courses/${course.id}/version/upgrade`, { method: 'POST' });
      if (res.ok) await refreshProgress(course.id);
    } finally {
      setUpgrading(false);
    }
  };

  const handleCopyVerifyLink = () => {
    if (!certResult?.certificate_number) return;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = `${origin}/verify/certificate/${certResult.certificate_number}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const getLinkedInCertUrl = () => {
    if (!certResult?.certificate_number || !course) return '#';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const verifyUrl = `${origin}/verify/certificate/${certResult.certificate_number}`;
    const now = new Date();
    const params = new URLSearchParams({
      startTask: 'CERTIFICATION_NAME',
      name: course.title || 'Course Certificate',
      organizationName: 'Axumia Learnings',
      issueYear: String(now.getFullYear()),
      issueMonth: String(now.getMonth() + 1),
      certUrl: verifyUrl,
      certId: certResult.certificate_number,
    });
    return `https://www.linkedin.com/profile/add?${params.toString()}`;
  };

  // ── Derived values ──────────────────────────────────────────────────────────
  const lessons       = progress?.lessons ?? [];
  const currentIndex  = lessons.findIndex(l => l.id === activeLesson?.id);
  const prevLesson    = currentIndex > 0                ? lessons[currentIndex - 1] : null;
  const nextLesson    = currentIndex < lessons.length - 1 ? lessons[currentIndex + 1] : null;
  const completionPct = progress?.completionPct ?? 0;
  const isComplete    = progress?.courseCompleted || completionPct >= 100;

  useEffect(() => {
    nextLessonRef.current = nextLesson;
  }, [nextLesson]);

  // Load existing certificate if course is already complete
  useEffect(() => {
    if (isComplete && course?.id && !certResult) {
      // Read only: this never issues a certificate
      authFetch(`/api/certificates/courses/${course.id}`)
        .then(r => r.ok ? r.json() : null)
        .then(d => {
          if (!d) return;
          if (d.status === 'issued' && d.certificate) setCertResult(d.certificate);
          else setCertReasons(d.status === 'not_eligible' ? d.reasons ?? [] : []);
        })
        .catch(() => {});
    }
  }, [isComplete, course?.id, certResult]);

  // Trigger celebration modal when course completion is reached
  useEffect(() => {
    if (isComplete && !hasTriggeredCelebration.current) {
      hasTriggeredCelebration.current = true;
      setShowCelebrationModal(true);
    }
  }, [isComplete]);

  // Auto-advance countdown timer
  useEffect(() => {
    if (autoAdvanceCountdown === null) return;
    if (autoAdvanceCountdown <= 0) {
      setAutoAdvanceCountdown(null);
      if (nextLessonRef.current) {
        doLoadLesson(nextLessonRef.current);
      }
      return;
    }
    const timer = setTimeout(() => {
      setAutoAdvanceCountdown(prev => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [autoAdvanceCountdown, doLoadLesson]);

  const handleVideoEnded = useCallback(() => {
    if (nextLessonRef.current) {
      setAutoAdvanceCountdown(5);
    }
  }, []);

  const isCurrentCompleted = Boolean(activeLesson && progress?.progressMap?.[activeLesson.id]?.completed);

  const handleToggleComplete = async () => {
    if (!activeLesson) return;
    setTogglingComplete(true);
    try {
      const pid = progress?.purchaseId;
      const res = await authFetch(`/api/courses/lessons/${activeLesson.id}/toggle-complete`, {
        method: 'POST',
        body: JSON.stringify({ purchaseId: pid }),
      });
      if (res.ok) {
        const data = await res.json();
        const cid = course?.id || courseRef.current?.id;
        if (cid) await refreshProgress(cid);
        if (data.completed) {
          setCompletionToast(`✅ "${activeLesson.title}" marked completed!`);
          setTimeout(() => setCompletionToast(''), 3000);
          awardXP('lesson_complete', { lesson_id: activeLesson.id, course_id: cid });
        }
      }
    } catch {
      /* silent */
    } finally {
      setTogglingComplete(false);
    }
  };

  const handleExportNotes = () => {
    if (!noteText.trim()) return;
    const blob = new Blob([noteText], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(activeLesson?.title || 'lesson').replace(/[^a-z0-9]/gi, '_').toLowerCase()}-notes.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const sections = progress?.sections ?? [];
  const sectionMap = useMemo(() => {
    const map: Record<string, CourseLesson[]> = {};
    const unsectioned: CourseLesson[] = [];
    for (const l of lessons) {
      if (l.section_id) {
        if (!map[l.section_id]) map[l.section_id] = [];
        map[l.section_id].push(l);
      } else {
        unsectioned.push(l);
      }
    }
    return { map, unsectioned };
  }, [lessons]);

  const isPackage = (activeLesson?.content_type as string) === 'package';
  const isPdf = activeLesson?.content_type === 'pdf' || videoUrl.toLowerCase().includes('.pdf');
  const isReading = (activeLesson?.content_type as string) === 'reading' || activeLesson?.content_type === 'text' || (!videoUrl && (activeLesson as any)?.requires_progress === false);
  const isYoutube = !isPdf && !isReading && (videoUrl.includes('youtube.com') || videoUrl.includes('youtu.be')
    || videoUrl.includes('youtube-nocookie.com'));
  const isVideo   = !isPdf && !isReading && !isYoutube && (
    videoUrl.includes('.mp4') || videoUrl.includes('.webm') ||
    activeLesson?.content_type === 'video'
  );

  const toggleSection = (id: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // ── Render: loading ─────────────────────────────────────────────────────────
  if (authLoading || (!course && !pageError)) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#07090f' }}>
        <div className="learn-spinner" />
        <style>{`
          .learn-spinner {
            width: 44px; height: 44px; border-radius: 50%;
            border: 3px solid rgba(34,197,94,0.2);
            border-top-color: #22c55e;
            animation: learnSpin 0.7s linear infinite;
          }
          @keyframes learnSpin { to { transform: rotate(360deg); } }
        `}</style>
      </main>
    );
  }

  // ── Render: error ───────────────────────────────────────────────────────────
  if (pageError) return (
    <main style={{ minHeight: '100vh', background: '#07090f', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem' }}>
      <div style={{ fontSize: '3rem' }}>⚠️</div>
      <h1 style={{ color: '#f87171', fontWeight: 700, fontSize: '1.2rem' }}>{pageError}</h1>
      {!inLms && <Link href="/courses" style={{ color: '#fde047', textDecoration: 'none', fontSize: '0.9rem' }}>← Back to courses</Link>}
    </main>
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Layout
  // ─────────────────────────────────────────────────────────────────────────────
  return (
    <main style={{ height: '100dvh', display: 'flex', flexDirection: 'column', background: '#07090f', overflow: 'hidden' }}>

      {/* ── Top Bar ────────────────────────────────────────────────────────── */}
      <header style={{
        height: 56, background: 'rgba(13,17,23,0.98)', borderBottom: '1px solid rgba(255,255,255,0.08)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 1rem', flexShrink: 0, zIndex: 60,
        backdropFilter: 'blur(12px)',
      }}>
        {/* Left: back + title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
{!inLms && (
          <Link href={`/courses/${slug}`} style={{
            color: '#fde047', textDecoration: 'none', fontSize: '0.82rem', fontWeight: 600,
            padding: '0.3rem 0.6rem', borderRadius: 8, background: 'rgba(253,224,71,0.08)',
            border: '1px solid rgba(253,224,71,0.2)', whiteSpace: 'nowrap', flexShrink: 0,
          }}>
            ← Back
          </Link>
          )}
          <span style={{
            fontWeight: 700, fontSize: '0.88rem', color: '#f1f5f9',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            display: 'none',
          }} className="topbar-title">{course?.title}</span>
        </div>

        {/* Center: progress bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flex: '0 1 260px' }}>
          <div style={{ flex: 1, height: 5, background: 'rgba(255,255,255,0.06)', borderRadius: 99, overflow: 'hidden' }}>
            <div style={{
              width: `${completionPct}%`, height: '100%',
              background: completionPct >= 100 ? '#10b981' : 'linear-gradient(90deg, #0c3b2e, #22c55e)',
              borderRadius: 99, transition: 'width 0.5s ease',
            }} />
          </div>
          <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 700, whiteSpace: 'nowrap' }}>
            {completionPct}%
          </span>
        </div>

        {/* Right: sidebar toggle */}
        <button
          onClick={() => {
            if (window.innerWidth < 768) {
              setMobileMenuOpen(o => !o);
            } else {
              setSidebarOpen(o => !o);
            }
          }}
          style={{
            background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.2)',
            borderRadius: 8, padding: '0.35rem 0.75rem', color: '#22c55e',
            cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0,
          }}
        >
          {sidebarOpen ? '✕ Hide' : '☰'} <span className="sidebar-label" style={{ display: 'none' }}>Curriculum</span>
        </button>
      </header>

      {/* ── Body ─────────────────────────────────────────────────────────────── */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>

        {/* ── Player Column ─────────────────────────────────────────────────── */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>

          {/* Video area */}
          <div style={{
            background: '#000', flexShrink: 0, position: 'relative',
            aspectRatio: '16/9', maxHeight: 'calc(100dvh - 56px - 52px - 44px)',
          }}>
            {loadingVideo ? (
              <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' }}>
                <div className="learn-spinner" />
              </div>
            ) : isPackage && activeLesson ? (
              <PackagePlayer
                key={activeLesson.id}
                lessonId={activeLesson.id}
                onProgress={packageProgress}
              />
            ) : isPdf ? (
              <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: '#0f172a' }}>
                <div style={{
                  padding: '0.6rem 1rem', background: 'rgba(15,23,42,0.95)', borderBottom: '1px solid rgba(255,255,255,0.08)',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f1f5f9', fontSize: '0.85rem', fontWeight: 600 }}>
                    <span style={{ fontSize: '1.1rem' }}>📄</span>
                    <span>Document Viewer: {activeLesson?.title}</span>
                  </div>
                  {(videoUrl || (activeLesson as any)?.external_url) && (
                    <a
                      href={videoUrl || (activeLesson as any)?.external_url}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        fontSize: '0.78rem', padding: '0.3rem 0.6rem', borderRadius: 6,
                        background: 'rgba(34,197,94,0.15)', color: '#22c55e', textDecoration: 'none',
                        border: '1px solid rgba(34,197,94,0.3)', fontWeight: 600,
                      }}
                    >
                      ↗ Open Full Window
                    </a>
                  )}
                </div>
                <iframe
                  src={videoUrl || (activeLesson as any)?.external_url}
                  style={{ width: '100%', flex: 1, border: 'none' }}
                  title="PDF Reader"
                />
              </div>
            ) : isReading ? (
              <div style={{
                width: '100%', height: '100%', overflowY: 'auto', padding: '2rem',
                background: '#0a0d14', color: '#e2e8f0', display: 'flex', flexDirection: 'column',
              }}>
                <div style={{ maxWidth: 750, margin: '0 auto', width: '100%' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 20, background: 'rgba(34,197,94,0.12)', color: '#22c55e', fontSize: '0.78rem', fontWeight: 600, marginBottom: '1rem' }}>
                    📖 Reading &amp; Lecture Notes
                  </div>
                  <h1 style={{ fontSize: '1.6rem', fontWeight: 800, color: '#fff', marginBottom: '1rem', fontFamily: 'Outfit, sans-serif' }}>
                    {activeLesson?.title}
                  </h1>
                  <div style={{ lineHeight: 1.8, fontSize: '0.95rem', color: '#cbd5e1', whiteSpace: 'pre-line' }}>
                    {activeLesson?.description || 'No reading notes provided for this lesson. Please check the Resources tab below for attached files.'}
                  </div>
                </div>
              </div>
            ) : !videoUrl ? (
              <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#0a0c12', color: '#374151' }}>
                <div style={{ fontSize: '3.5rem', marginBottom: '1rem', opacity: 0.3 }}>▶</div>
                <p style={{ fontSize: '0.88rem', color: '#475569' }}>Select a lesson from the sidebar</p>
              </div>
            ) : isYoutube ? (
              <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                <ProtectedYouTubePlayer
                  videoUrl={videoUrl}
                  title={activeLesson?.title}
                  autoplay
                  style={{ borderRadius: 0, minHeight: 0, height: '100%' }}
                  onProgress={(cur, dur) => {
                    const pid = progressRef.current?.purchaseId;
                    const lid = activeLessonRef.current?.id;
                    if (lid && pid && dur > 0) {
                      sendProgress(lid, cur, dur, pid);
                    }
                  }}
                  onEnded={() => {
                    const pid = progressRef.current?.purchaseId;
                    const lid = activeLessonRef.current?.id;
                    if (lid && pid) {
                      const dur = activeLessonRef.current?.duration_s || 300;
                      sendProgress(lid, dur, dur, pid);
                    }
                    handleVideoEnded();
                  }}
                />
                {/* Auto Advance Overlay */}
                {autoAdvanceCountdown !== null && (
                  <div style={{
                    position: 'absolute', inset: 0, zIndex: 50,
                    background: 'rgba(7, 9, 15, 0.94)',
                    backdropFilter: 'blur(8px)',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    gap: '1.25rem', padding: '1.5rem', textAlign: 'center',
                  }}>
                    <div style={{ fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: '#fde047', fontWeight: 800 }}>
                      Up Next in {autoAdvanceCountdown}s
                    </div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#f8fafc', maxWidth: 520, lineHeight: 1.3 }}>
                      {nextLesson?.title}
                    </div>
                    <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'center', marginTop: '0.5rem' }}>
                      <button
                        onClick={() => setAutoAdvanceCountdown(null)}
                        style={{
                          background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)',
                          color: '#cbd5e1', padding: '0.55rem 1.4rem', borderRadius: 10, fontWeight: 700,
                          cursor: 'pointer', fontSize: '0.85rem', transition: 'all 0.15s ease',
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => {
                          setAutoAdvanceCountdown(null);
                          if (nextLesson) doLoadLesson(nextLesson);
                        }}
                        style={{
                          background: 'linear-gradient(135deg, #0c3b2e, #15805a)', border: 'none',
                          color: '#fde047', padding: '0.55rem 1.6rem', borderRadius: 10, fontWeight: 700,
                          cursor: 'pointer', fontSize: '0.85rem', boxShadow: '0 4px 16px rgba(12,59,46,0.45)',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        Play Next ▶
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : isVideo ? (
              <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                <video
                  ref={videoRef}
                  src={videoUrl}
                  controls
                  autoPlay
                  playsInline
                  style={{ width: '100%', height: '100%', background: '#000' }}
                  onEnded={() => {
                    const vid = videoRef.current;
                    const pid = progressRef.current?.purchaseId || '';
                    const lid = activeLessonRef.current?.id || '';
                    if (vid && pid && lid) {
                      sendProgress(lid, vid.duration, vid.duration, pid);
                    }
                    handleVideoEnded();
                  }}
                />
                {/* Auto Advance Overlay */}
                {autoAdvanceCountdown !== null && (
                  <div style={{
                    position: 'absolute', inset: 0, zIndex: 50,
                    background: 'rgba(7, 9, 15, 0.94)',
                    backdropFilter: 'blur(8px)',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    gap: '1.25rem', padding: '1.5rem', textAlign: 'center',
                  }}>
                    <div style={{ fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: '#fde047', fontWeight: 800 }}>
                      Up Next in {autoAdvanceCountdown}s
                    </div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#f8fafc', maxWidth: 520, lineHeight: 1.3 }}>
                      {nextLesson?.title}
                    </div>
                    <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'center', marginTop: '0.5rem' }}>
                      <button
                        onClick={() => setAutoAdvanceCountdown(null)}
                        style={{
                          background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)',
                          color: '#cbd5e1', padding: '0.55rem 1.4rem', borderRadius: 10, fontWeight: 700,
                          cursor: 'pointer', fontSize: '0.85rem', transition: 'all 0.15s ease',
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => {
                          setAutoAdvanceCountdown(null);
                          if (nextLesson) doLoadLesson(nextLesson);
                        }}
                        style={{
                          background: 'linear-gradient(135deg, #0c3b2e, #15805a)', border: 'none',
                          color: '#fde047', padding: '0.55rem 1.6rem', borderRadius: 10, fontWeight: 700,
                          cursor: 'pointer', fontSize: '0.85rem', boxShadow: '0 4px 16px rgba(12,59,46,0.45)',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        Play Next ▶
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <iframe src={videoUrl} style={{ width: '100%', height: '100%', border: 'none' }} allowFullScreen />
            )}
          </div>

          {/* ── Lesson nav bar ────────────────────────────────────────────── */}
          <div style={{
            padding: '0.5rem 1rem', background: 'rgba(13,17,23,0.95)',
            borderTop: '1px solid rgba(255,255,255,0.04)',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            flexShrink: 0, height: 52, gap: '0.5rem',
          }}>
            <button
              onClick={() => prevLesson && doLoadLesson(prevLesson)}
              disabled={!prevLesson}
              style={{
                background: prevLesson ? 'rgba(253,224,71,0.1)' : 'transparent',
                border: `1px solid ${prevLesson ? 'rgba(253,224,71,0.3)' : 'rgba(255,255,255,0.06)'}`,
                borderRadius: 8, color: prevLesson ? '#fde047' : '#374151',
                padding: '0.35rem 0.85rem', cursor: prevLesson ? 'pointer' : 'not-allowed',
                fontSize: '0.82rem', fontWeight: 600, transition: 'all 0.15s',
                flexShrink: 0,
              }}
            >
              ← Prev
            </button>

            <div style={{ textAlign: 'center', flex: 1, padding: '0 0.5rem', minWidth: 0 }}>
              <div style={{
                fontWeight: 700, fontSize: '0.87rem', color: '#f1f5f9',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {activeLesson?.title || 'No lesson selected'}
              </div>
              <div style={{ fontSize: '0.7rem', color: '#475569', marginTop: 1 }}>
                {currentIndex >= 0 ? `${currentIndex + 1} / ${lessons.length}` : ''}
                {activeLesson?.duration_s ? ` · ${fmtDuration(activeLesson.duration_s)}` : ''}
              </div>
            </div>

            {/* Toggle Completion Button */}
            <button
              onClick={handleToggleComplete}
              disabled={togglingComplete || !activeLesson}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                background: isCurrentCompleted ? 'rgba(16,185,129,0.15)' : 'rgba(255,255,255,0.05)',
                border: `1px solid ${isCurrentCompleted ? 'rgba(16,185,129,0.4)' : 'rgba(255,255,255,0.1)'}`,
                borderRadius: 8,
                color: isCurrentCompleted ? '#34d399' : '#94a3b8',
                padding: '0.35rem 0.85rem',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: togglingComplete ? 'wait' : 'pointer',
                transition: 'all 0.15s ease',
                flexShrink: 0,
              }}
            >
              {togglingComplete ? '…' : isCurrentCompleted ? '✓ Completed' : '○ Mark Complete'}
            </button>

            <button
              onClick={() => nextLesson && doLoadLesson(nextLesson)}
              disabled={!nextLesson}
              style={{
                background: nextLesson ? 'rgba(253,224,71,0.1)' : 'transparent',
                border: `1px solid ${nextLesson ? 'rgba(253,224,71,0.3)' : 'rgba(255,255,255,0.06)'}`,
                borderRadius: 8, color: nextLesson ? '#fde047' : '#374151',
                padding: '0.35rem 0.85rem', cursor: nextLesson ? 'pointer' : 'not-allowed',
                fontSize: '0.82rem', fontWeight: 600, transition: 'all 0.15s',
                flexShrink: 0,
              }}
            >
              Next →
            </button>
          </div>

          {/* ── Tabs ──────────────────────────────────────────────────────── */}
          <div style={{
            height: 44, display: 'flex', borderBottom: '1px solid rgba(255,255,255,0.05)',
            background: '#0d1117', flexShrink: 0,
          }}>
            {(['overview', 'notes', 'materials', 'quiz'] as TabId[]).map(tab => {
              const labels: Record<TabId, string> = {
                overview:  'Overview',
                notes:     `Notes${noteText ? ' •' : ''}`,
                materials: `Materials${materials.length > 0 ? ` (${materials.length})` : ''}`,
                quiz:      'Quiz',
              };

              return (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  style={{
                    flex: 1, border: 'none', background: 'transparent',
                    color: activeTab === tab ? '#fde047' : '#64748b',
                    fontWeight: activeTab === tab ? 700 : 500,
                    fontSize: '0.8rem', cursor: 'pointer',
                    borderBottom: activeTab === tab ? '2px solid #fde047' : '2px solid transparent',
                    transition: 'all 0.15s', letterSpacing: '0.01em',
                  }}
                >
                  {labels[tab]}
                </button>
              );
            })}
          </div>

          {/* ── Tab content ───────────────────────────────────────────────── */}
          <div style={{ flex: 1, overflowY: 'auto', background: '#07090f' }}>

            {/* Overview */}
            {activeTab === 'overview' && (
              <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {activeLesson?.description && (
                  <div style={{
                    background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)',
                    borderRadius: 12, padding: '1rem',
                  }}>
                    <h3 style={{ fontWeight: 600, fontSize: '0.82rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.5rem' }}>
                      About this lesson
                    </h3>
                    <p style={{ color: '#cbd5e1', fontSize: '0.875rem', lineHeight: 1.7 }}>
                      {activeLesson.description}
                    </p>
                  </div>
                )}

                {/* Lessons added after this learner's version are optional until they choose to follow the new version */}
                {(progress?.newLessons?.length ?? 0) > 0 && (
                  <div style={{
                    background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.25)',
                    borderRadius: 14, padding: '1rem 1.25rem', marginBottom: '1rem',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap',
                  }}>
                    <div style={{ color: '#cbd5e1', fontSize: '0.85rem', lineHeight: 1.5 }}>
                      The instructor added {progress!.newLessons!.length} lesson{progress!.newLessons!.length !== 1 ? 's' : ''} since you enrolled.
                      They are optional for your certificate unless you switch to the new version.
                    </div>
                    <button
                      onClick={handleUpgradeVersion}
                      disabled={upgrading}
                      style={{
                        background: 'rgba(99,102,241,0.2)', border: '1px solid rgba(99,102,241,0.4)',
                        color: '#c7d2fe', padding: '0.5rem 1rem', borderRadius: 10, fontWeight: 700,
                        fontSize: '0.82rem', cursor: upgrading ? 'wait' : 'pointer',
                      }}
                    >
                      {upgrading ? 'Switching…' : 'Switch to the new version'}
                    </button>
                  </div>
                )}

                {/* Course completion + certificate */}
                {isComplete && (
                  <div style={{
                    background: 'linear-gradient(135deg, rgba(16,185,129,0.1), rgba(212,175,55,0.08))',
                    border: '1px solid rgba(212,175,55,0.3)', borderRadius: 16, padding: '1.5rem',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(212,175,55,0.15)', border: '1px solid rgba(212,175,55,0.35)', padding: '0.25rem 0.75rem', borderRadius: 99, color: '#fde047', fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                        🏆 Verified Certificate
                      </div>
                      {certResult?.certificate_number && (
                        <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontFamily: 'monospace' }}>
                          ID: {certResult.certificate_number}
                        </span>
                      )}
                    </div>

                    <div style={{ fontWeight: 800, fontSize: '1.2rem', color: '#f8fafc', marginBottom: '0.35rem' }}>
                      🎉 Congratulations on Finishing {course?.title}!
                    </div>
                    <p style={{ color: '#cbd5e1', fontSize: '0.85rem', lineHeight: 1.6, marginBottom: '1.25rem' }}>
                      You have successfully satisfied all learning modules and passed the course curriculum. Your verified credential is permanently registered.
                    </p>

                    {certReasons.length > 0 && !certResult?.certificate_number && (
                      <ul style={{ color: '#fbbf24', fontSize: '0.82rem', margin: '0 0 0.75rem 1rem', lineHeight: 1.6 }}>
                        {certReasons.slice(0, 5).map((r) => <li key={r}>{r}</li>)}
                      </ul>
                    )}

                    {certResult?.error && (
                      <div style={{ color: '#f87171', fontSize: '0.83rem', marginBottom: '0.75rem', background: 'rgba(239,68,68,0.1)', padding: '0.5rem 0.75rem', borderRadius: 8, border: '1px solid rgba(239,68,68,0.2)' }}>
                        ⚠ {certResult.error}
                      </div>
                    )}

                    {certResult?.certificate_number ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                          <button
                            type="button"
                            onClick={handleDownloadCertificate}
                            style={{
                              border: 'none', cursor: 'pointer',
                              display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                              background: 'linear-gradient(135deg,#d4af37,#b58c28)',
                              color: '#fff', padding: '0.65rem 1.4rem', borderRadius: 10,
                              fontWeight: 700, fontSize: '0.88rem', textDecoration: 'none',
                              boxShadow: '0 4px 14px rgba(212,175,55,0.35)',
                            }}
                          >
                            📥 Download PDF
                          </button>

                          <a
                            href={`/verify/certificate/${certResult.certificate_number}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                              background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)',
                              color: '#818cf8', padding: '0.65rem 1.25rem', borderRadius: 10,
                              fontWeight: 700, fontSize: '0.88rem', textDecoration: 'none',
                            }}
                          >
                            👁 Verify Credential ↗
                          </a>

                          <a
                            href={getLinkedInCertUrl()}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                              background: 'rgba(10,102,194,0.15)', border: '1px solid rgba(10,102,194,0.35)',
                              color: '#60a5fa', padding: '0.65rem 1.25rem', borderRadius: 10,
                              fontWeight: 700, fontSize: '0.88rem', textDecoration: 'none',
                            }}
                          >
                            💼 Add to LinkedIn
                          </a>

                          <button
                            type="button"
                            onClick={handleCopyVerifyLink}
                            style={{
                              background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)',
                              color: '#cbd5e1', padding: '0.65rem 1.1rem', borderRadius: 10,
                              fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer',
                            }}
                          >
                            {copiedLink ? '✓ Link Copied!' : '📋 Copy Link'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={handleClaimCertificate}
                        disabled={claimingCert}
                        style={{
                          background: 'linear-gradient(135deg,#d4af37,#b58c28)',
                          border: 'none', color: '#fff', padding: '0.75rem 1.75rem',
                          borderRadius: 10, fontWeight: 800, fontSize: '0.92rem',
                          cursor: claimingCert ? 'wait' : 'pointer',
                          opacity: claimingCert ? 0.7 : 1,
                          boxShadow: '0 4px 18px rgba(212,175,55,0.35)',
                        }}
                      >
                        🎓 {claimingCert ? 'Generating Verified Credential…' : 'Claim Verified Certificate'}
                      </button>
                    )}
                  </div>
                )}

                {/* Empty state */}
                {!activeLesson?.description && !isComplete && (
                  <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#374151' }}>
                    <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>▶</div>
                    <p style={{ fontSize: '0.85rem' }}>Select a lesson to see its details here.</p>
                  </div>
                )}
              </div>
            )}

            {/* Notes */}
            {activeTab === 'notes' && (
              <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', height: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ fontWeight: 600, fontSize: '0.85rem', color: '#94a3b8' }}>
                    My Notes — {activeLesson?.title || 'Select a lesson'}
                  </h3>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    {noteSaved && (
                      <span style={{ fontSize: '0.72rem', color: '#10b981', fontWeight: 600 }}>
                        ✓ Saved
                      </span>
                    )}
                    {noteText.trim() && (
                      <button
                        onClick={handleExportNotes}
                        style={{
                          background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.25)',
                          borderRadius: 6, color: '#818cf8', padding: '0.25rem 0.6rem',
                          fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer',
                        }}
                      >
                        ↓ Export (.md)
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  value={noteText}
                  onChange={e => handleNoteChange(e.target.value)}
                  disabled={!activeLesson}
                  placeholder={activeLesson ? 'Write your notes for this lesson…' : 'Select a lesson first'}
                  style={{
                    flex: 1, minHeight: 240, resize: 'vertical',
                    background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 10, padding: '0.875rem', color: '#f1f5f9',
                    fontSize: '0.875rem', lineHeight: 1.7, outline: 'none',
                    fontFamily: 'var(--font-inter), sans-serif',
                    transition: 'border-color 0.15s',
                  }}
                  onFocus={e => { e.target.style.borderColor = 'rgba(99,102,241,0.5)'; }}
                  onBlur={e => { e.target.style.borderColor = 'rgba(255,255,255,0.08)'; }}
                />
                <p style={{ fontSize: '0.72rem', color: '#374151' }}>
                  Notes are saved locally in your browser per lesson.
                </p>
              </div>
            )}

            {/* Materials */}
            {activeTab === 'materials' && (
              <div style={{ padding: '1.25rem' }}>

                {materials.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#374151' }}>
                    <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>📁</div>
                    <p style={{ fontSize: '0.85rem' }}>No materials for this lesson.</p>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <h3 style={{ fontWeight: 600, fontSize: '0.85rem', color: '#94a3b8', marginBottom: '0.25rem' }}>
                      Lesson Resources ({materials.length})
                    </h3>
                    {materials.map(mat => (
                      <div key={mat.id} style={{
                        display: 'flex', alignItems: 'center', gap: '0.875rem',
                        background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)',
                        borderRadius: 10, padding: '0.875rem 1rem',
                        transition: 'border-color 0.15s',
                      }}>
                        <span style={{ fontSize: '1.5rem', flexShrink: 0 }}>
                          {materialIcon(mat.material_type)}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: '0.875rem', color: '#f1f5f9', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {mat.title}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: 2 }}>
                            {mat.material_type.toUpperCase()}
                            {mat.file_size ? ` · ${fmtFileSize(mat.file_size)}` : ''}
                          </div>
                          {mat.description && (
                            <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 3 }}>
                              {mat.description}
                            </div>
                          )}
                        </div>
                        {(mat.material_type === 'pdf' || mat.file_name?.toLowerCase().endsWith('.pdf')) && (
                          <button
                            onClick={() => handlePreviewPdf(mat)}
                            style={{
                              background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)',
                              borderRadius: 8, color: '#818cf8', padding: '0.4rem 0.75rem',
                              fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', flexShrink: 0,
                            }}
                          >
                            👁 Preview
                          </button>
                        )}
                        {mat.is_downloadable && (
                          <button
                            onClick={() => handleDownload(mat)}
                            disabled={downloadingId === mat.id}
                            style={{
                              background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.25)',
                              borderRadius: 8, color: '#818cf8', padding: '0.4rem 0.75rem',
                              fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', flexShrink: 0,
                              opacity: downloadingId === mat.id ? 0.6 : 1,
                            }}
                          >
                            {downloadingId === mat.id ? '…' : '↓ Download'}
                          </button>
                        )}
                        {mat.material_type === 'link' && mat.file_url && (
                          <a
                            href={mat.file_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.25)',
                              borderRadius: 8, color: '#818cf8', padding: '0.4rem 0.75rem',
                              fontSize: '0.78rem', fontWeight: 600, textDecoration: 'none', flexShrink: 0,
                            }}
                          >
                            Open ↗
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Quiz */}
            {activeTab === 'quiz' && activeLesson && (
              <div style={{ padding: '1.25rem' }}>
                <QuizPlayer lessonId={activeLesson.id} />
              </div>
            )}
            {activeTab === 'quiz' && !activeLesson && (
              <div style={{ padding: '3rem', textAlign: 'center', color: '#374151', fontSize: '0.85rem' }}>
                Select a lesson to view its quiz.
              </div>
            )}
          </div>
        </div>

        {/* ── Sidebar (desktop) ─────────────────────────────────────────────── */}
        {sidebarOpen && (
          <aside style={{
            width: 320, background: '#0d1117', borderInlineStart: '1px solid rgba(255,255,255,0.05)',
            display: 'flex', flexDirection: 'column', flexShrink: 0,
          }} className="learn-sidebar">
            <SidebarContent
              sections={sections}
              sectionMap={sectionMap.map}
              unsectioned={sectionMap.unsectioned}
              lessons={lessons}
              activeLesson={activeLesson}
              progress={progress}
              completionPct={completionPct}
              collapsedSections={collapsedSections}
              toggleSection={toggleSection}
              doLoadLesson={doLoadLesson}
            />
          </aside>
        )}

        {/* ── Mobile sidebar overlay ────────────────────────────────────────── */}
        {mobileMenuOpen && (
          <>
            {/* Backdrop */}
            <div
              onClick={() => setMobileMenuOpen(false)}
              style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 70 }}
            />
            {/* Drawer */}
            <aside style={{
              position: 'fixed', top: 56, insetInlineEnd: 0, bottom: 0, width: 320,
              background: '#0d1117', borderInlineStart: '1px solid rgba(99,102,241,0.15)',
              display: 'flex', flexDirection: 'column', zIndex: 80,
              animation: 'slideInRight 0.2s ease',
            }}>
              <SidebarContent
                sections={sections}
                sectionMap={sectionMap.map}
                unsectioned={sectionMap.unsectioned}
                lessons={lessons}
                activeLesson={activeLesson}
                progress={progress}
                completionPct={completionPct}
                collapsedSections={collapsedSections}
                toggleSection={toggleSection}
                doLoadLesson={(l) => { doLoadLesson(l); setMobileMenuOpen(false); }}
              />
            </aside>
          </>
        )}
      </div>

      {/* ── Completion Toast ──────────────────────────────────────────────────── */}
      {completionToast && (
        <div style={{
          position: 'fixed', bottom: '2rem', left: '50%', transform: 'translateX(-50%)',
          background: 'linear-gradient(135deg,#10b981,#059669)',
          color: '#fff', padding: '0.75rem 1.75rem', borderRadius: 12,
          fontWeight: 700, fontSize: '0.9rem',
          boxShadow: '0 8px 32px rgba(16,185,129,0.35)', zIndex: 9999,
          animation: 'slideUpToast 0.3s ease',
          display: 'flex', alignItems: 'center', gap: '0.5rem',
        }}>
          {completionToast}
        </div>
      )}

      <style>{`
        @keyframes learnSpin { to { transform: rotate(360deg); } }
        @keyframes slideUpToast {
          from { opacity: 0; transform: translateX(-50%) translateY(16px); }
          to   { opacity: 1; transform: translateX(-50%) translateY(0); }
        }
        @keyframes slideInRight {
          from { transform: translateX(100%); }
          to   { transform: translateX(0); }
        }
        ::-webkit-scrollbar { width: 4px; height: 4px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 99px; }
        ::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.15); }

        /* Mobile responsive */
        @media (max-width: 767px) {
          .learn-sidebar { display: none !important; }
          .topbar-title  { display: block !important; max-width: 140px; }
          .sidebar-label { display: inline !important; }
        }
        @media (min-width: 768px) {
          .topbar-title  { display: block !important; }
          .sidebar-label { display: inline !important; }
        }
      `}</style>

      {/* Modal PDF Preview for Materials */}
      {pdfPreviewModalUrl && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 100,
          background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)',
          display: 'flex', flexDirection: 'column',
        }}>
          <div style={{
            height: 54, background: '#0f172a', borderBottom: '1px solid rgba(255,255,255,0.1)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 1.5rem',
            flexShrink: 0,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#fff', fontSize: '0.9rem', fontWeight: 600 }}>
              <span>📄</span> Preview: {pdfPreviewModalUrl.title}
            </div>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
              <a
                href={pdfPreviewModalUrl.url}
                target="_blank"
                rel="noreferrer"
                style={{
                  padding: '0.35rem 0.75rem', borderRadius: 6, background: 'rgba(255,255,255,0.1)',
                  color: '#fff', fontSize: '0.8rem', textDecoration: 'none', fontWeight: 600,
                }}
              >
                Open in Tab ↗
              </a>
              <button
                type="button"
                onClick={() => setPdfPreviewModalUrl(null)}
                style={{
                  background: 'none', border: 'none', color: '#ef4444', fontSize: '1.2rem',
                  cursor: 'pointer', padding: '0.2rem 0.5rem', fontWeight: 700,
                }}
              >
                ✕
              </button>
            </div>
          </div>
          <iframe
            src={pdfPreviewModalUrl.url}
            style={{ width: '100%', flex: 1, border: 'none' }}
            title="PDF Document Preview"
          />
        </div>
      )}

      {/* ── Course Completion Celebration Modal ─────────────────────────────── */}
      {showCelebrationModal && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 110,
          background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(10px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: '1.5rem', animation: 'fadeIn 0.25s ease',
        }}>
          <div style={{
            maxWidth: 520, width: '100%', background: '#0d1117',
            border: '1px solid rgba(212,175,55,0.4)', borderRadius: 24,
            padding: '2.5rem 2rem', textAlign: 'center', position: 'relative',
            boxShadow: '0 24px 60px rgba(0,0,0,0.8), 0 0 50px rgba(212,175,55,0.15)',
          }}>
            <button
              type="button"
              onClick={() => setShowCelebrationModal(false)}
              style={{
                position: 'absolute', top: 18, insetInlineEnd: 18, background: 'none',
                border: 'none', color: '#64748b', fontSize: '1.2rem', cursor: 'pointer',
                fontWeight: 700,
              }}
            >
              ✕
            </button>

            <div style={{ fontSize: '3.5rem', marginBottom: '0.75rem' }}>
              🎓
            </div>

            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              background: 'rgba(212,175,55,0.15)', border: '1px solid rgba(212,175,55,0.35)',
              borderRadius: 99, padding: '0.3rem 0.85rem', color: '#fde047',
              fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em',
              marginBottom: '1rem',
            }}>
              ✨ 100% Curriculum Completed
            </div>

            <h2 style={{ fontSize: '1.6rem', fontWeight: 800, color: '#f8fafc', marginBottom: '0.75rem', lineHeight: 1.25 }}>
              Congratulations!
            </h2>

            <p style={{ color: '#94a3b8', fontSize: '0.92rem', lineHeight: 1.6, marginBottom: '1.75rem' }}>
              You have completed every lesson in <strong style={{ color: '#f1f5f9' }}>{course?.title}</strong>. Your verifiable certificate is ready to claim and add to your resume.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {certResult?.certificate_number ? (
                <>
                  <button
                    type="button"
                    onClick={() => { setShowCelebrationModal(false); handleDownloadCertificate(); }}
                    style={{
                      border: 'none', cursor: 'pointer',
                      background: 'linear-gradient(135deg,#d4af37,#b58c28)',
                      color: '#fff', padding: '0.85rem 1.5rem', borderRadius: 12,
                      fontWeight: 800, fontSize: '0.95rem', textDecoration: 'none',
                      boxShadow: '0 4px 18px rgba(212,175,55,0.4)',
                    }}
                  >
                    📥 Download Certificate PDF
                  </button>
                  <a
                    href={`/verify/certificate/${certResult.certificate_number}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setShowCelebrationModal(false)}
                    style={{
                      background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)',
                      color: '#818cf8', padding: '0.75rem 1.5rem', borderRadius: 12,
                      fontWeight: 700, fontSize: '0.88rem', textDecoration: 'none',
                    }}
                  >
                    👁 View Verified Credential Page ↗
                  </a>
                </>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    await handleClaimCertificate();
                  }}
                  disabled={claimingCert}
                  style={{
                    background: 'linear-gradient(135deg,#d4af37,#b58c28)', border: 'none',
                    color: '#fff', padding: '0.85rem 1.5rem', borderRadius: 12,
                    fontWeight: 800, fontSize: '0.95rem', cursor: claimingCert ? 'wait' : 'pointer',
                    boxShadow: '0 4px 18px rgba(212,175,55,0.4)', opacity: claimingCert ? 0.7 : 1,
                  }}
                >
                  🎓 {claimingCert ? 'Generating Certificate…' : 'Claim Certificate Now'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowCelebrationModal(false)}
                style={{
                  background: 'transparent', border: 'none', color: '#64748b',
                  fontSize: '0.85rem', cursor: 'pointer', padding: '0.5rem',
                }}
              >
                Continue Reviewing Course
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

// ─── Sidebar Content Component ────────────────────────────────────────────────

interface SidebarProps {
  sections: any[];
  sectionMap: Record<string, CourseLesson[]>;
  unsectioned: CourseLesson[];
  lessons: CourseLesson[];
  activeLesson: CourseLesson | null;
  progress: CourseProgress | null;
  completionPct: number;
  collapsedSections: Set<string>;
  toggleSection: (id: string) => void;
  doLoadLesson: (l: CourseLesson) => void;
}

function SidebarContent({
  sections, sectionMap, unsectioned, lessons,
  activeLesson, progress, completionPct,
  collapsedSections, toggleSection, doLoadLesson,
}: SidebarProps) {
  return (
    <>
      {/* Header */}
      <div style={{ padding: '0.875rem 1rem', borderBottom: '1px solid rgba(255,255,255,0.05)', flexShrink: 0 }}>
        <div style={{ fontWeight: 700, fontSize: '0.85rem', color: '#f1f5f9', marginBottom: '0.5rem' }}>
          Course Content
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#475569', marginBottom: '0.4rem' }}>
          <span>{progress?.completedLessons ?? 0} / {progress?.totalLessons ?? 0} completed</span>
          <span style={{ color: completionPct >= 100 ? '#10b981' : '#6366f1', fontWeight: 700 }}>
            {completionPct}%
          </span>
        </div>
        <div style={{ height: 3, background: 'rgba(255,255,255,0.05)', borderRadius: 99, overflow: 'hidden' }}>
          <div style={{
            width: `${completionPct}%`, height: '100%',
            background: completionPct >= 100 ? '#10b981' : 'linear-gradient(90deg,#6366f1,#818cf8)',
            borderRadius: 99, transition: 'width 0.5s',
          }} />
        </div>
      </div>

      {/* Lesson list */}
      <div style={{ overflowY: 'auto', flex: 1 }}>
        {sections.length > 0 ? (
          <>
            {sections.map((sec: any) => {
              const sl = sectionMap[sec.id] || [];
              if (!sl.length) return null;
              const done = sl.filter(l => progress?.progressMap?.[l.id]?.completed).length;
              const isCollapsed = collapsedSections.has(sec.id);
              return (
                <div key={sec.id}>
                  <button
                    onClick={() => toggleSection(sec.id)}
                    style={{
                      width: '100%', textAlign: 'start',
                      padding: '0.6rem 1rem', background: 'rgba(255,255,255,0.02)',
                      border: 'none', borderBottom: '1px solid rgba(255,255,255,0.04)',
                      cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.75rem', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                        {sec.title}
                      </div>
                      <div style={{ fontSize: '0.68rem', color: '#374151', marginTop: 1 }}>
                        {done}/{sl.length} completed
                      </div>
                    </div>
                    <span style={{ color: '#475569', fontSize: '0.7rem' }}>
                      {isCollapsed ? '▿' : '▾'}
                    </span>
                  </button>
                  {!isCollapsed && sl.map(l => (
                    <LessonRow
                      key={l.id} lesson={l}
                      active={activeLesson?.id === l.id}
                      progressMap={progress?.progressMap}
                      onClick={() => doLoadLesson(l)}
                    />
                  ))}
                </div>
              );
            })}
            {unsectioned.length > 0 && (
              <div>
                <div style={{ padding: '0.5rem 1rem', background: 'rgba(255,255,255,0.01)', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                  <div style={{ fontSize: '0.72rem', color: '#374151', fontWeight: 600 }}>Other Lessons</div>
                </div>
                {unsectioned.map(l => (
                  <LessonRow
                    key={l.id} lesson={l}
                    active={activeLesson?.id === l.id}
                    progressMap={progress?.progressMap}
                    onClick={() => doLoadLesson(l)}
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          lessons.map(l => (
            <LessonRow
              key={l.id} lesson={l}
              active={activeLesson?.id === l.id}
              progressMap={progress?.progressMap}
              onClick={() => doLoadLesson(l)}
            />
          ))
        )}
      </div>
    </>
  );
}

// ─── Lesson Row ───────────────────────────────────────────────────────────────

interface LessonRowProps {
  lesson: CourseLesson;
  active: boolean;
  progressMap: Record<string, any> | undefined;
  onClick: () => void;
}

function LessonRow({ lesson, active, progressMap, onClick }: LessonRowProps) {
  const prog        = progressMap?.[lesson.id];
  const isCompleted = !!prog?.completed;
  const pct         = prog?.pct ?? 0;
  const isLocked    = !!lesson.is_locked && !isCompleted;

  const typeIcon: Record<string, string> = {
    video: '🎞', youtube: '▶', pdf: '📄', audio: '🎵', text: '📖', quiz: '❓', package: '🧩',
  };
  const icon = typeIcon[lesson.content_type] ?? '▶';

  return (
    <button
      onClick={onClick}
      style={{
        width: '100%', textAlign: 'start',
        padding: '0.7rem 1rem', background: active ? 'rgba(99,102,241,0.08)' : 'transparent',
        borderInlineStart: `3px solid ${active ? '#6366f1' : 'transparent'}`,
        border: 'none', borderTop: '1px solid rgba(255,255,255,0.025)',
        cursor: 'pointer', display: 'flex', alignItems: 'flex-start', gap: '0.7rem',
        transition: 'background 0.12s',
      }}
      onMouseEnter={e => { if (!active) (e.currentTarget as HTMLButtonElement).style.background = 'rgba(255,255,255,0.015)'; }}
      onMouseLeave={e => { if (!active) (e.currentTarget as HTMLButtonElement).style.background = 'transparent'; }}
    >
      {/* Status circle */}
      <div style={{
        width: 20, height: 20, borderRadius: '50%', flexShrink: 0, marginTop: 2,
        background: isCompleted ? '#10b981' : active ? 'rgba(99,102,241,0.25)' : 'rgba(255,255,255,0.04)',
        border: `2px solid ${isCompleted ? '#10b981' : active ? '#6366f1' : 'rgba(255,255,255,0.08)'}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '0.6rem', color: '#fff', fontWeight: 800,
      }}>
        {isCompleted ? '✓' : isLocked ? '🔒' : active ? '▶' : ''}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontSize: '0.82rem', fontWeight: active ? 700 : 500,
          color: active ? '#f1f5f9' : isCompleted ? '#4b5563' : '#cbd5e1',
          lineHeight: 1.4, overflow: 'hidden', textOverflow: 'ellipsis',
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
        }}>
          {icon} {lesson.title}
        </div>
        <div style={{ fontSize: '0.68rem', color: '#374151', marginTop: 2, display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
          {lesson.duration_s && <span>{fmtDuration(lesson.duration_s)}</span>}
          {lesson.is_free_preview && (
            <span style={{ color: '#10b981', fontWeight: 700, fontSize: '0.65rem', border: '1px solid rgba(16,185,129,0.3)', padding: '0 3px', borderRadius: 3 }}>
              FREE
            </span>
          )}
          {isLocked && <span title="Pass the earlier quiz to unlock">Locked</span>}
          {lesson.is_required === false && <span title="Added after you enrolled">Optional</span>}
        </div>
        {pct > 0 && !isCompleted && (
          <div style={{ marginTop: 4, height: 2, background: 'rgba(255,255,255,0.05)', borderRadius: 99, overflow: 'hidden' }}>
            <div style={{ width: `${pct}%`, height: '100%', background: '#6366f1', borderRadius: 99 }} />
          </div>
        )}
      </div>
    </button>
  );
}
