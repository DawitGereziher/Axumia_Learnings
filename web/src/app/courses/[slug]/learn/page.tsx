'use client';

import React, {
  useEffect, useRef, useState, useCallback, useMemo,
} from 'react';
import { useAuth } from '@/context/AuthContext';
import LessonQA from '@/components/learn/LessonQA';
import MessageButton from '@/components/messages/MessageButton';
import { API, authFetch, isEmbedded } from '@/lib/auth';
import { attachHls, isHls } from '@/lib/hls';
import { SPEEDS, ShortcutsDialog, SpeedSelect, saveSpeed, savedSpeed, usePlayerShortcuts } from '@/components/learn/PlayerControls';
import { responseError } from '@/lib/http';
import PackagePlayer from '@/components/PackagePlayer';
import {
  downloadCertificatePdf,
  type CourseProgress,
  type CourseLesson,
  type LessonMaterial,
} from '@/lib/api';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import ProtectedYouTubePlayer from '@/components/ProtectedYouTubePlayer';
import QuizPlayer from '@/components/quiz/QuizPlayer';
import TutorPanel from '@/components/tutor/TutorPanel';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import Dialog from '@/components/Dialog';
import CaptionOverlay from '@/components/media/CaptionOverlay';
import TranscriptPanel from '@/components/media/TranscriptPanel';
import EmbeddedContent from '@/components/media/EmbeddedContent';
import { defaultCaption } from '@/components/media/LessonMedia';
import { trackDisplayName, useCaptionSources, useLessonTracks } from '@/components/media/textTracks';



// ─── Helpers ─────────────────────────────────────────────────────────────────


function fmtDuration(s: number | null | undefined) {
  if (!s) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

function fmtFileSize(bytes: number | null, format: ReturnType<typeof useFormatter>) {
  if (!bytes) return '';
  if (bytes < 1024) return format.number(bytes, { style: 'unit', unit: 'byte', unitDisplay: 'short' });
  if (bytes < 1024 * 1024) return format.number(bytes / 1024, { style: 'unit', unit: 'kilobyte', unitDisplay: 'short', maximumFractionDigits: 1 });
  return format.number(bytes / 1024 / 1024, { style: 'unit', unit: 'megabyte', unitDisplay: 'short', maximumFractionDigits: 1 });
}

function materialIcon(type: string) {
  const map: Record<string, string> = {
    pdf: '📄', document: '📝', link: '🔗', zip: '📦', image: '🖼', other: '📎',
  };
  return map[type] || '📎';
}

type TabId = 'overview' | 'notes' | 'materials' | 'quiz' | 'qa' | 'tutor';
const TABS: TabId[] = ['overview', 'notes', 'materials', 'quiz', 'qa', 'tutor'];


// ─── Main Component ───────────────────────────────────────────────────────────

export default function CourseLearnPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = React.use(params as any) as { slug: string };
  const { user, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const t = useTranslations('learn');
  const format = useFormatter();
  const locale = useLocale();
  // Inside an LMS frame (/lti/learn) the links back into the catalogue are hidden: those pages
  // refuse to be framed.
  const inLms = usePathname()?.startsWith('/lti/') ?? false;

  // Course + progress state
  const [course, setCourse]           = useState<any>(null);
  const [progress, setProgress]       = useState<CourseProgress | null>(null);
  const [activeLesson, setActiveLesson] = useState<CourseLesson | null>(null);
  const [videoUrl, setVideoUrl]         = useState('');
  // Data saver (phase D): the playlists for each mode and what the lesson costs in data
  const [saverInfo, setSaverInfo] = useState<{
    on: boolean; mode: 'low' | 'audio'; standard_url: string; low_url: string; audio_url: string;
    mb: { standard: number; low: number; audio: number } | null;
  } | null>(null);
  const [videoPoster, setVideoPoster]   = useState<string | null>(null);
  /** Second to resume the open lesson's video at, fixed when the lesson opens. */
  const [resumeAt, setResumeAt]         = useState(0);
  const [loadingVideo, setLoadingVideo] = useState(false);
  const [pageError, setPageError]       = useState('');

  // UI state
  const [sidebarOpen, setSidebarOpen]   = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeTab, setActiveTab]       = useState<TabId>('overview');
  const [completionToast, setCompletionToast] = useState('');
  const [completeError, setCompleteError] = useState('');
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

  // Notes, kept on the server so they follow the learner to the phone (part 18)
  const [noteText, setNoteText]         = useState('');
  const [noteState, setNoteState]       = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const noteSaveTimer                   = useRef<NodeJS.Timeout | null>(null);
  const [exportingNotes, setExportingNotes] = useState(false);
  // Playback speed, remembered between lessons and visits (part 18)
  // The speed control only shows once a video has loaded, so reading storage here is safe
  const [speed, setSpeed]               = useState(savedSpeed);
  const [showShortcuts, setShowShortcuts] = useState(false);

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
  const [mediaTime, setMediaTime] = useState(0);
  const lessonTracks = useLessonTracks(activeLesson?.id);
  const captionSources = useCaptionSources(activeLesson?.id, lessonTracks, (x) => trackDisplayName(x, locale));
  const startCaption = defaultCaption(captionSources, locale);

  useEffect(() => { activeLessonRef.current  = activeLesson; }, [activeLesson]);
  useEffect(() => { progressRef.current      = progress;     }, [progress]);
  useEffect(() => { courseRef.current        = course;       }, [course]);

  // ── Load the note for the active lesson ──────────────────────────────────
  // Notes used to live in this browser only; one found here moves to the account once.
  useEffect(() => {
    const lessonId = activeLesson?.id;
    if (!lessonId) return;
    let cancelled = false;
    const local = typeof window !== 'undefined' ? localStorage.getItem(`note:${lessonId}`) || '' : '';
    (async () => {
      try {
        const res = await authFetch(`/api/courses/lessons/${lessonId}/note`);
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json() as { body?: string };
        const server = data.body ?? '';
        if (cancelled) return;
        if (!server && local.trim()) {
          const put = await authFetch(`/api/courses/lessons/${lessonId}/note`, {
            method: 'PUT', body: JSON.stringify({ body: local }),
          });
          if (put.ok) localStorage.removeItem(`note:${lessonId}`);
          if (!cancelled) setNoteText(local);
        } else {
          if (server && local) localStorage.removeItem(`note:${lessonId}`);
          setNoteText(server || local);
        }
        setNoteState('idle');
      } catch {
        if (!cancelled) { setNoteText(local); setNoteState('idle'); }
      }
    })();
    return () => { cancelled = true; };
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
        // With the session attached, so buyers can still open a course that was archived since.
        const res  = await authFetch(`/api/courses/${slug}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || t('notFound'));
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
          // The first lesson reads its resume position from here before the effect below has run.
          progressRef.current = prog;

          const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
          const targetLessonId = urlParams?.get('lesson');
          const matchingLesson = targetLessonId ? prog.lessons?.find(l => l.id === targetLessonId) : null;
          const firstUnfinished = prog.lessons?.find(l => !prog.progressMap[l.id]?.completed);
          const defaultLesson   = matchingLesson || firstUnfinished || prog.lessons?.[0];
          if (defaultLesson) doLoadLesson(defaultLesson, courseId, prog.purchaseId ?? undefined);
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
            setCompletionToast(`✅ ${t('lessonCompleted', { title: activeLessonRef.current?.title ?? '' })}`);
            setTimeout(() => setCompletionToast(''), 3500);
            // XP for the lesson (and the course) is awarded by the server when it records completion.
          }
        }
      }
    } catch { /* silent */ }
  }, [refreshProgress, t]);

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
    setSaverInfo(null);
    setVideoPoster(null);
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

    // Resume where the learner stopped, unless the lesson is finished or they stopped at the very end.
    const saved = progressRef.current?.progressMap?.[lesson.id];
    const watched = Math.floor(saved?.watchedS ?? 0);
    const nearEnd = lesson.duration_s ? watched >= lesson.duration_s - 10 : false;
    setResumeAt(saved?.completed || nearEnd || watched < 5 ? 0 : watched);

    // Course packages start through their own launch (PackagePlayer), not a media address.
    if ((lesson.content_type as string) === 'package') {
      setLoadingVideo(false);
      return;
    }

    try {
      const res  = await authFetch(`/api/courses/lessons/${lesson.id}/video-url`);
      const data = await res.json();
      if (res.ok) {
        // A transcoded video comes as an HLS playlist on this API (part 17)
        if (data.url) setVideoUrl(data.format === 'hls' && data.url.startsWith('/') ? `${API}${data.url}` : data.url);
        setSaverInfo(data.data_saver ? { ...data.data_saver, mb: data.data_mb ?? null } : null);
        setVideoPoster(typeof data.poster === 'string' ? data.poster : null);
        if (pid) {
          // Reading lessons complete when opened; text lessons have no media address at all.
          if (lesson.requires_progress === false) {
            await sendProgress(lesson.id, 0, 0, pid);
            refreshProgress(cid);
          } else if (data.url) {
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
    setNoteState('saving');
    if (noteSaveTimer.current) clearTimeout(noteSaveTimer.current);
    const lessonId = activeLesson?.id;
    noteSaveTimer.current = setTimeout(async () => {
      if (!lessonId) return;
      try {
        const res = await authFetch(`/api/courses/lessons/${lessonId}/note`, {
          method: 'PUT', body: JSON.stringify({ body: val }),
        });
        if (!res.ok) throw new Error(String(res.status));
        // Saved on the account; a copy left in this browser would come back after a deletion
        localStorage.removeItem(`note:${lessonId}`);
        setNoteState('saved');
      } catch {
        // Keep it in this browser until the next save gets through
        localStorage.setItem(`note:${lessonId}`, val);
        setNoteState('error');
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
        alert(data.message || t('downloadFailed'));
      }
    } catch {
      alert(t('networkError'));
    }
    setDownloadingId(null);
  }, [t]);

  const handlePreviewPdf = useCallback(async (mat: LessonMaterial) => {
    try {
      const res  = await authFetch(`/api/courses/materials/${mat.id}/download-url`);
      const data = await res.json();
      if (res.ok && data.url) {
        setPdfPreviewModalUrl({ url: data.url, title: mat.title });
      } else {
        alert(data.message || t('previewFailed'));
      }
    } catch {
      alert(t('networkError'));
    }
  }, [t]);

  // ── Certificate ─────────────────────────────────────────────────────────────
  const handleClaimCertificate = async () => {
    if (!course) return;
    setClaimingCert(true); setCertResult(null);
    try {
      const res  = await authFetch(`/api/certificates/courses/${course.id}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        if (Array.isArray(data.reasons)) setCertReasons(data.reasons);
        throw new Error(data.message || t('certificateFailed'));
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
    setCompleteError('');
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
          setCompletionToast(`✅ ${t('lessonMarkedComplete', { title: activeLesson.title })}`);
          setTimeout(() => setCompletionToast(''), 3000);
        }
      } else {
        // e.g. 409 LESSON_COMPLETES_BY_WATCHING, or a lesson still locked behind a quiz
        setCompleteError(await responseError(res, t('completeFailed')));
        setTimeout(() => setCompleteError(''), 5000);
      }
    } catch {
      setCompleteError(t('networkError'));
      setTimeout(() => setCompleteError(''), 5000);
    } finally {
      setTogglingComplete(false);
    }
  };

  // Every note of this course as one Markdown file, in curriculum order
  const handleExportNotes = async () => {
    const cid = course?.id || courseRef.current?.id;
    if (!cid) return;
    setExportingNotes(true);
    try {
      const res = await authFetch(`/api/courses/${cid}/notes`);
      const notes = res.ok
        ? await res.json() as { lesson_title: string; section_title: string | null; body: string }[]
        : [];
      const list = notes.length ? notes : noteText.trim()
        ? [{ lesson_title: activeLesson?.title || '', section_title: null, body: noteText }] : [];
      if (!list.length) return;
      let md = `# ${course?.title ?? ''}\n`;
      let section: string | null = null;
      for (const n of list) {
        if (n.section_title && n.section_title !== section) { section = n.section_title; md += `\n## ${section}\n`; }
        md += `\n### ${n.lesson_title}\n\n${n.body.trim()}\n`;
      }
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(course?.title || 'course').replace(/[^a-z0-9]/gi, '_').toLowerCase()}-notes.md`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(a.href);
    } finally {
      setExportingNotes(false);
    }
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
    videoUrl.includes('.mp4') || videoUrl.includes('.webm') || isHls(videoUrl) ||
    activeLesson?.content_type === 'video'
  );

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, videoUrl]);
  const changeSpeed = useCallback((v: number) => { setSpeed(v); saveSpeed(v); }, []);
  usePlayerShortcuts({
    video: videoRef,
    enabled: isVideo,
    onNext: () => { if (nextLesson) doLoadLesson(nextLesson); },
    onPrevious: () => { if (prevLesson) doLoadLesson(prevLesson); },
    onSpeed: (d) => {
      const i = SPEEDS.indexOf(speed as typeof SPEEDS[number]);
      const next = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? 1 : i) + d))];
      changeSpeed(next);
    },
    onHelp: () => setShowShortcuts(true),
  });

  // HLS needs hls.js outside Safari; a plain file plays through src as before
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideo || !isHls(videoUrl)) return;
    let detach: (() => void) | undefined;
    let cancelled = false;
    attachHls(video, videoUrl).then((d) => {
      if (cancelled) d();
      else detach = d;
    }).catch(() => { video.src = videoUrl; });
    return () => { cancelled = true; detach?.(); };
  }, [videoUrl, isVideo]);

  // Arrow keys, Home and End move between tabs (WAI-ARIA tabs pattern).
  const onTabKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.indexOf(activeTab);
    const rtl = document.documentElement.dir === 'rtl';
    let next: number | null = null;
    if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) next = (i + 1) % TABS.length;
    else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) next = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    setActiveTab(TABS[next]);
    document.getElementById(`learn-tab-${TABS[next]}`)?.focus();
  };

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
      {!inLms && <Link href="/courses" style={{ color: '#fde047', textDecoration: 'none', fontSize: '0.9rem' }}><span className="flip-rtl" aria-hidden="true">←</span> {t('backToCourses')}</Link>}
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
          <Link href={`/courses/${slug}`} aria-label={t('backToCourse')} style={{
            color: '#fde047', textDecoration: 'none', fontSize: '0.82rem', fontWeight: 600,
            padding: '0.3rem 0.6rem', borderRadius: 8, background: 'rgba(253,224,71,0.08)',
            border: '1px solid rgba(253,224,71,0.2)', whiteSpace: 'nowrap', flexShrink: 0,
          }}>
            <span className="flip-rtl" aria-hidden="true">←</span> {t('back')}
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
          <div role="progressbar" aria-label={t('progressLabel')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={completionPct} style={{ flex: 1, height: 5, background: 'rgba(255,255,255,0.06)', borderRadius: 99, overflow: 'hidden' }}>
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
          type="button"
          aria-label={sidebarOpen ? t('hideCurriculum') : t('showCurriculum')}
          aria-controls="learn-curriculum"
          aria-expanded={sidebarOpen}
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
          <span aria-hidden="true">{sidebarOpen ? '✕' : '☰'}</span> {sidebarOpen ? t('hide') : ''} <span className="sidebar-label" style={{ display: 'none' }}>{t('curriculum')}</span>
        </button>
      </header>

      {/* ── Body ─────────────────────────────────────────────────────────────── */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>

        {/* ── Player Column ─────────────────────────────────────────────────── */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>

          {/* Video area */}
          <section aria-label={t('lessonContent', { title: activeLesson?.title ?? '' })} style={{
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
                    <span aria-hidden="true" style={{ fontSize: '1.1rem' }}>📄</span>
                    <span>{t('documentViewer', { title: activeLesson?.title ?? '' })}</span>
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
                      <span aria-hidden="true">↗</span> {t('openNewTab')}
                    </a>
                  )}
                </div>
                <iframe
                  src={videoUrl || (activeLesson as any)?.external_url}
                  style={{ width: '100%', flex: 1, border: 'none' }}
                  title={t('pdfTitle', { title: activeLesson?.title ?? '' })}
                />
              </div>
            ) : isReading ? (
              <div style={{
                width: '100%', height: '100%', overflowY: 'auto', padding: '2rem',
                background: '#0a0d14', color: '#e2e8f0', display: 'flex', flexDirection: 'column',
              }}>
                <div style={{ maxWidth: 750, margin: '0 auto', width: '100%' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 20, background: 'rgba(34,197,94,0.12)', color: '#22c55e', fontSize: '0.78rem', fontWeight: 600, marginBottom: '1rem' }}>
                    <span aria-hidden="true">📖</span> {t('readingBadge')}
                  </div>
                  <h2 style={{ fontSize: '1.6rem', fontWeight: 800, color: '#fff', marginBottom: '1rem', fontFamily: 'Outfit, sans-serif' }}>
                    {activeLesson?.title}
                  </h2>
                  <div style={{ lineHeight: 1.8, fontSize: '0.95rem', color: '#cbd5e1', whiteSpace: 'pre-line' }}>
                    {activeLesson?.description || t('noReadingNotes')}
                  </div>
                </div>
              </div>
            ) : !videoUrl ? (
              <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#0a0c12', color: '#94a3b8' }}>
                <div aria-hidden="true" style={{ fontSize: '3.5rem', marginBottom: '1rem', opacity: 0.3 }}>▶</div>
                <p style={{ fontSize: '0.88rem', color: '#94a3b8' }}>{t('selectFromSidebar')}</p>
              </div>
            ) : isYoutube ? (
              <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                <ProtectedYouTubePlayer
                  videoUrl={videoUrl}
                  title={activeLesson?.title}
                  autoplay
                  startSeconds={resumeAt}
                  style={{ borderRadius: 0, minHeight: 0, height: '100%' }}
                  onTimeUpdate={setMediaTime}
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
                {activeLesson && <CaptionOverlay lessonId={activeLesson.id} tracks={lessonTracks} time={mediaTime} />}
                {autoAdvanceCountdown !== null && (
                  <AutoAdvanceOverlay
                    seconds={autoAdvanceCountdown}
                    nextTitle={nextLesson?.title}
                    onCancel={() => setAutoAdvanceCountdown(null)}
                    onPlay={() => {
                      setAutoAdvanceCountdown(null);
                      if (nextLesson) doLoadLesson(nextLesson);
                    }}
                  />
                )}
              </div>
            ) : isVideo ? (
              <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                {saverInfo && (
                  <DataSaverPill
                    info={saverInfo}
                    onToggle={async () => {
                      const on = !saverInfo.on;
                      const res = await authFetch('/api/reach/settings', {
                        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ data_saver: on }),
                      }).catch(() => null);
                      if (!res?.ok) return;
                      const next = on ? (saverInfo.mode === 'audio' ? saverInfo.audio_url : saverInfo.low_url) : saverInfo.standard_url;
                      setSaverInfo({ ...saverInfo, on });
                      setResumeAt(Math.floor(videoRef.current?.currentTime ?? 0));
                      setVideoUrl(`${API}${next}`);
                    }}
                  />
                )}
                <video
                  ref={videoRef}
                  src={isHls(videoUrl) ? undefined : videoUrl}
                  poster={videoPoster ?? undefined}
                  controls
                  preload={saverInfo?.on ? 'none' : 'auto'}
                  autoPlay={!saverInfo?.on}
                  playsInline
                  aria-label={activeLesson?.title}
                  onTimeUpdate={(e) => setMediaTime(e.currentTarget.currentTime)}
                  onLoadedMetadata={(e) => {
                    // Resume where the learner stopped last time.
                    const vid = e.currentTarget;
                    vid.playbackRate = speed;
                    if (resumeAt > 0 && (!vid.duration || resumeAt < vid.duration - 1)) vid.currentTime = resumeAt;
                  }}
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
                >
                  {captionSources.map((s) => (
                    <track key={s.id} kind={s.kind} srcLang={s.srcLang} label={s.label} src={s.src} default={s.id === startCaption} />
                  ))}
                </video>
                {autoAdvanceCountdown !== null && (
                  <AutoAdvanceOverlay
                    seconds={autoAdvanceCountdown}
                    nextTitle={nextLesson?.title}
                    onCancel={() => setAutoAdvanceCountdown(null)}
                    onPlay={() => {
                      setAutoAdvanceCountdown(null);
                      if (nextLesson) doLoadLesson(nextLesson);
                    }}
                  />
                )}
              </div>
            ) : (
              (activeLesson?.content_type as string) === 'embedded'
                ? <EmbeddedContent code={videoUrl} title={activeLesson?.title ?? ''} />
                : <iframe src={videoUrl} title={activeLesson?.title ?? ''} style={{ width: '100%', height: '100%', border: 'none' }} allowFullScreen />
            )}
          </section>

          {/* ── Lesson nav bar ────────────────────────────────────────────── */}
          <div style={{
            padding: '0.5rem 1rem', background: 'rgba(13,17,23,0.95)',
            borderTop: '1px solid rgba(255,255,255,0.04)',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            flexShrink: 0, height: 52, gap: '0.5rem',
          }}>
            <button
              type="button"
              onClick={() => prevLesson && doLoadLesson(prevLesson)}
              disabled={!prevLesson}
              aria-label={t('previousLesson')}
              style={{
                background: prevLesson ? 'rgba(253,224,71,0.1)' : 'transparent',
                border: `1px solid ${prevLesson ? 'rgba(253,224,71,0.3)' : 'rgba(255,255,255,0.06)'}`,
                borderRadius: 8, color: prevLesson ? '#fde047' : '#94a3b8',
                padding: '0.35rem 0.85rem', cursor: prevLesson ? 'pointer' : 'not-allowed',
                fontSize: '0.82rem', fontWeight: 600, transition: 'all 0.15s',
                flexShrink: 0,
              }}
            >
              <span className="flip-rtl" aria-hidden="true">←</span> {t('previous')}
            </button>

            <div style={{ textAlign: 'center', flex: 1, padding: '0 0.5rem', minWidth: 0 }}>
              <div style={{
                fontWeight: 700, fontSize: '0.87rem', color: '#f1f5f9',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {activeLesson?.title || t('noLessonSelected')}
              </div>
              <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginTop: 1 }}>
                {currentIndex >= 0 ? t('position', { current: currentIndex + 1, total: lessons.length }) : ''}
                {activeLesson?.duration_s ? ` · ${fmtDuration(activeLesson.duration_s)}` : ''}
              </div>
            </div>

            {isVideo && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <SpeedSelect value={speed} onChange={changeSpeed} />
                <button
                  type="button"
                  onClick={() => setShowShortcuts(true)}
                  aria-label={t('player.shortcutsTitle')}
                  title={t('player.shortcutsTitle')}
                  style={{ background: 'transparent', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-secondary)', padding: '0.15rem 0.45rem', fontSize: '0.75rem', cursor: 'pointer' }}
                >
                  <span aria-hidden="true">⌨</span>
                </button>
              </div>
            )}
            {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}

            {/* Toggle Completion Button: reading lessons only; video and audio complete by being watched.
                A staff preview records no progress, so it has no button. */}
            {activeLesson?.requires_progress === false && !progress?.staffPreview ? (
            <button
              type="button"
              aria-pressed={isCurrentCompleted}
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
              {togglingComplete ? t('saving') : isCurrentCompleted ? <><span aria-hidden="true">✓</span> {t('completed')}</> : <><span aria-hidden="true">○</span> {t('markComplete')}</>}
            </button>
            ) : isCurrentCompleted ? (
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                color: '#34d399', fontSize: '0.8rem', fontWeight: 700, flexShrink: 0,
              }}>
                <span aria-hidden="true">✓</span> {t('completed')}
              </span>
            ) : null}

            <button
              type="button"
              onClick={() => nextLesson && doLoadLesson(nextLesson)}
              disabled={!nextLesson}
              aria-label={t('nextLesson')}
              style={{
                background: nextLesson ? 'rgba(253,224,71,0.1)' : 'transparent',
                border: `1px solid ${nextLesson ? 'rgba(253,224,71,0.3)' : 'rgba(255,255,255,0.06)'}`,
                borderRadius: 8, color: nextLesson ? '#fde047' : '#94a3b8',
                padding: '0.35rem 0.85rem', cursor: nextLesson ? 'pointer' : 'not-allowed',
                fontSize: '0.82rem', fontWeight: 600, transition: 'all 0.15s',
                flexShrink: 0,
              }}
            >
              {t('next')} <span className="flip-rtl" aria-hidden="true">→</span>
            </button>
          </div>

          {/* ── Tabs ──────────────────────────────────────────────────────── */}
          <div role="tablist" aria-label={t('lessonTabs')} onKeyDown={onTabKey} style={{
            height: 44, display: 'flex', borderBottom: '1px solid rgba(255,255,255,0.05)',
            background: '#0d1117', flexShrink: 0,
          }}>
            {TABS.map(tab => {
              const labels: Record<TabId, React.ReactNode> = {
                overview:  t('tabOverview'),
                notes:     <>{t('tabNotes')}{noteText ? <span aria-hidden="true"> •</span> : null}</>,
                materials: materials.length > 0 ? t('tabMaterialsCount', { count: materials.length }) : t('tabMaterials'),
                quiz:      t('tabQuiz'),
                qa:        t('tabQa'),
                tutor:     t('tabTutor'),
              };

              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  id={`learn-tab-${tab}`}
                  aria-selected={activeTab === tab}
                  aria-controls="learn-tabpanel"
                  tabIndex={activeTab === tab ? 0 : -1}
                  onClick={() => setActiveTab(tab)}
                  style={{
                    flex: 1, border: 'none', background: 'transparent',
                    color: activeTab === tab ? '#fde047' : '#94a3b8',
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
          <div role="tabpanel" id="learn-tabpanel" aria-labelledby={`learn-tab-${activeTab}`} tabIndex={0} style={{ flex: 1, overflowY: 'auto', background: '#07090f' }}>

            {/* Overview */}
            {activeTab === 'overview' && (
              <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {activeLesson && (isYoutube || isVideo) && (
                  <TranscriptPanel
                    lessonId={activeLesson.id}
                    tracks={lessonTracks}
                    time={mediaTime}
                    onSeek={isVideo ? (s) => { const v = videoRef.current; if (v) { v.currentTime = s; v.focus(); } } : undefined}
                  />
                )}
                {activeLesson?.description && (
                  <div style={{
                    background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)',
                    borderRadius: 12, padding: '1rem',
                  }}>
                    <h3 style={{ fontWeight: 600, fontSize: '0.82rem', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.5rem' }}>
                      {t('aboutLesson')}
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
                      {t('newLessons', { count: progress!.newLessons!.length })}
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
                      {upgrading ? t('switching') : t('switchVersion')}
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
                        <span aria-hidden="true">🏆</span> {t('verifiedCertificate')}
                      </div>
                      {certResult?.certificate_number && (
                        <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontFamily: 'monospace' }}>
                          {t('certificateId', { id: certResult.certificate_number })}
                        </span>
                      )}
                    </div>

                    <div style={{ fontWeight: 800, fontSize: '1.2rem', color: '#f8fafc', marginBottom: '0.35rem' }}>
                      <span aria-hidden="true">🎉</span> {t('finished', { course: course?.title ?? '' })}
                    </div>
                    <p style={{ color: '#cbd5e1', fontSize: '0.85rem', lineHeight: 1.6, marginBottom: '1.25rem' }}>
                      {t('finishedBody')}
                    </p>

                    {certReasons.length > 0 && !certResult?.certificate_number && (
                      <ul style={{ color: '#fbbf24', fontSize: '0.82rem', margin: '0 0 0.75rem 1rem', lineHeight: 1.6 }}>
                        {certReasons.slice(0, 5).map((r) => <li key={r}>{r}</li>)}
                      </ul>
                    )}

                    {certResult?.error && (
                      <div role="alert" style={{ color: '#f87171', fontSize: '0.83rem', marginBottom: '0.75rem', background: 'rgba(239,68,68,0.1)', padding: '0.5rem 0.75rem', borderRadius: 8, border: '1px solid rgba(239,68,68,0.2)' }}>
                        <span aria-hidden="true">⚠</span> {certResult.error}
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
                              color: '#0f172a', padding: '0.65rem 1.4rem', borderRadius: 10,
                              fontWeight: 700, fontSize: '0.88rem', textDecoration: 'none',
                              boxShadow: '0 4px 14px rgba(212,175,55,0.35)',
                            }}
                          >
                            <span aria-hidden="true">📥</span> {t('downloadPdf')}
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
                            <span aria-hidden="true">👁</span> {t('verifyCredential')} <span aria-hidden="true">↗</span>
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
                            <span aria-hidden="true">💼</span> {t('addToLinkedIn')}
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
                            <span aria-live="polite">{copiedLink ? t('linkCopied') : t('copyLink')}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={handleClaimCertificate}
                        disabled={claimingCert}
                        style={{
                          background: 'linear-gradient(135deg,#d4af37,#b58c28)',
                          border: 'none', color: '#0f172a', padding: '0.75rem 1.75rem',
                          borderRadius: 10, fontWeight: 800, fontSize: '0.92rem',
                          cursor: claimingCert ? 'wait' : 'pointer',
                          opacity: claimingCert ? 0.7 : 1,
                          boxShadow: '0 4px 18px rgba(212,175,55,0.35)',
                        }}
                      >
                        <span aria-hidden="true">🎓</span> {claimingCert ? t('generatingCredential') : t('claimCertificate')}
                      </button>
                    )}
                  </div>
                )}

                {/* Empty state */}
                {!activeLesson?.description && !isComplete && (
                  <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#94a3b8' }}>
                    <div aria-hidden="true" style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>▶</div>
                    <p style={{ fontSize: '0.85rem' }}>{t('selectForDetails')}</p>
                  </div>
                )}
              </div>
            )}

            {/* Notes */}
            {activeTab === 'notes' && (
              <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', height: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 id="learn-notes-heading" style={{ fontWeight: 600, fontSize: '0.85rem', color: '#94a3b8' }}>
                    {t('myNotes', { lesson: activeLesson?.title || t('chooseLesson') })}
                  </h3>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span role="status" aria-live="polite" style={{ fontSize: '0.72rem', fontWeight: 600, color: noteState === 'error' ? 'var(--error)' : noteState === 'saved' ? 'var(--success)' : 'var(--text-muted)' }}>
                      {noteState === 'saving' && t('notesSaving')}
                      {noteState === 'saved' && <><span aria-hidden="true">✓</span> {t('saved')}</>}
                      {noteState === 'error' && t('notesSaveFailed')}
                    </span>
                    {(noteText.trim() || course?.id) && (
                      <button
                        onClick={handleExportNotes}
                        disabled={exportingNotes}
                        style={{
                          background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.25)',
                          borderRadius: 6, color: '#818cf8', padding: '0.25rem 0.6rem',
                          fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer',
                        }}
                      >
                        <span aria-hidden="true">↓</span> {t('exportAllNotes')}
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  value={noteText}
                  onChange={e => handleNoteChange(e.target.value)}
                  disabled={!activeLesson}
                  aria-labelledby="learn-notes-heading"
                  aria-describedby="learn-notes-hint"
                  placeholder={activeLesson ? t('notesPlaceholder') : t('selectLessonFirst')}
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
                <p id="learn-notes-hint" style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                  {t('notesSynced')}
                </p>
              </div>
            )}

            {/* Materials */}
            {activeTab === 'materials' && (
              <div style={{ padding: '1.25rem' }}>

                {materials.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#94a3b8' }}>
                    <div aria-hidden="true" style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>📁</div>
                    <p style={{ fontSize: '0.85rem' }}>{t('noMaterials')}</p>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <h3 style={{ fontWeight: 600, fontSize: '0.85rem', color: '#94a3b8', marginBottom: '0.25rem' }}>
                      {t('lessonResources', { count: materials.length })}
                    </h3>
                    {materials.map(mat => (
                      <div key={mat.id} style={{
                        display: 'flex', alignItems: 'center', gap: '0.875rem',
                        background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)',
                        borderRadius: 10, padding: '0.875rem 1rem',
                        transition: 'border-color 0.15s',
                      }}>
                        <span aria-hidden="true" style={{ fontSize: '1.5rem', flexShrink: 0 }}>
                          {materialIcon(mat.material_type)}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: '0.875rem', color: '#f1f5f9', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {mat.title}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: 2 }}>
                            {mat.material_type.toUpperCase()}
                            {mat.file_size ? ` · ${fmtFileSize(mat.file_size, format)}` : ''}
                          </div>
                          {mat.description && (
                            <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: 3 }}>
                              {mat.description}
                            </div>
                          )}
                        </div>
                        {(mat.material_type === 'pdf' || mat.file_name?.toLowerCase().endsWith('.pdf')) && (
                          <button
                            type="button"
                            aria-label={t('previewOf', { title: mat.title })}
                            onClick={() => handlePreviewPdf(mat)}
                            style={{
                              background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)',
                              borderRadius: 8, color: '#818cf8', padding: '0.4rem 0.75rem',
                              fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', flexShrink: 0,
                            }}
                          >
                            <span aria-hidden="true">👁</span> {t('preview')}
                          </button>
                        )}
                        {mat.is_downloadable && (
                          <button
                            type="button"
                            aria-label={t('downloadOf', { title: mat.title })}
                            onClick={() => handleDownload(mat)}
                            disabled={downloadingId === mat.id}
                            style={{
                              background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.25)',
                              borderRadius: 8, color: '#818cf8', padding: '0.4rem 0.75rem',
                              fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', flexShrink: 0,
                              opacity: downloadingId === mat.id ? 0.6 : 1,
                            }}
                          >
                            {downloadingId === mat.id ? t('saving') : <><span aria-hidden="true">↓</span> {t('download')}</>}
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
                            {t('open')} <span aria-hidden="true">↗</span>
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
                <QuizPlayer
                  lessonId={activeLesson.id}
                  onSubmitted={() => {
                    // A passed gating quiz unlocks later lessons; re-read the locks and completion.
                    const cid = course?.id || courseRef.current?.id;
                    if (cid) refreshProgress(cid);
                  }}
                />
              </div>
            )}
            {/* Q&A (L-06) */}
            {activeTab === 'qa' && course?.id && course?.instructor?.user_id && user && user.id !== course.instructor.user_id && (
              <div style={{ padding: '1rem 1.25rem 0', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <MessageButton contextType="course" contextId={course.id} label={t('messageInstructor')} compact />
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('messageInstructorHint')}</span>
              </div>
            )}
            {activeTab === 'qa' && activeLesson && (
              <LessonQA lessonId={activeLesson.id} courseId={course?.id ?? null} instructorUserId={course?.instructor?.user_id ?? null} />
            )}
            {activeTab === 'tutor' && course?.id && (
              <TutorPanel courseId={course.id} lessonId={activeLesson?.id ?? null} />
            )}
            {activeTab === 'qa' && !activeLesson && (
              <div style={{ padding: '3rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                {t('selectForQa')}
              </div>
            )}
            {activeTab === 'quiz' && !activeLesson && (
              <div style={{ padding: '3rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                {t('selectForQuiz')}
              </div>
            )}
          </div>
        </div>

        {/* ── Sidebar (desktop) ─────────────────────────────────────────────── */}
        {sidebarOpen && (
          <aside id="learn-curriculum" aria-label={t('courseContent')} style={{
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
            <div aria-hidden="true"
              onClick={() => setMobileMenuOpen(false)}
              style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 70 }}
            />
            {/* Drawer */}
            <aside id="learn-curriculum-mobile" aria-label={t('courseContent')} style={{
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
          background: 'linear-gradient(135deg,#047857,#065f46)',
          color: '#fff', padding: '0.75rem 1.75rem', borderRadius: 12,
          fontWeight: 700, fontSize: '0.9rem',
          boxShadow: '0 8px 32px rgba(16,185,129,0.35)', zIndex: 9999,
          animation: 'slideUpToast 0.3s ease',
          display: 'flex', alignItems: 'center', gap: '0.5rem',
        }} role="status">
          {completionToast}
        </div>
      )}
      {completeError && (
        <div style={{
          position: 'fixed', bottom: completionToast ? '5.5rem' : '2rem', left: '50%', transform: 'translateX(-50%)',
          background: 'linear-gradient(135deg,#b91c1c,#7f1d1d)',
          color: '#fff', padding: '0.75rem 1.75rem', borderRadius: 12,
          fontWeight: 700, fontSize: '0.9rem',
          boxShadow: '0 8px 32px rgba(239,68,68,0.35)', zIndex: 9999,
          animation: 'slideUpToast 0.3s ease',
          display: 'flex', alignItems: 'center', gap: '0.5rem',
        }} role="alert">
          {completeError}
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

      {/* Material preview */}
      <Dialog
        open={!!pdfPreviewModalUrl}
        onClose={() => setPdfPreviewModalUrl(null)}
        title={t('previewTitle', { title: pdfPreviewModalUrl?.title ?? '' })}
        maxWidth={1100}
        dark
      >
        {pdfPreviewModalUrl && (
          <>
            <p style={{ margin: '0 0 0.75rem' }}>
              <a href={pdfPreviewModalUrl.url} target="_blank" rel="noreferrer" style={{ color: '#a5b4fc', fontSize: '0.85rem', fontWeight: 600 }}>
                {t('openInTab')} <span aria-hidden="true">↗</span>
              </a>
            </p>
            <iframe
              src={pdfPreviewModalUrl.url}
              style={{ width: '100%', height: '75vh', border: 'none', background: '#fff' }}
              title={t('pdfTitle', { title: pdfPreviewModalUrl.title })}
            />
          </>
        )}
      </Dialog>

      {/* Course completion */}
      <Dialog
        open={showCelebrationModal}
        onClose={() => setShowCelebrationModal(false)}
        title={t('congratulations')}
        maxWidth={520}
        dark
      >
        <div style={{ textAlign: 'center' }}>
          <div aria-hidden="true" style={{ fontSize: '3.5rem', marginBottom: '0.75rem' }}>🎓</div>
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            background: 'rgba(212,175,55,0.15)', border: '1px solid rgba(212,175,55,0.35)',
            borderRadius: 99, padding: '0.3rem 0.85rem', color: '#fde047',
            fontSize: '0.75rem', fontWeight: 800, letterSpacing: '0.04em', marginBottom: '1rem',
          }}>
            <span aria-hidden="true">✨</span> {t('allComplete')}
          </div>
          <p style={{ color: '#cbd5e1', fontSize: '0.92rem', lineHeight: 1.6, marginBottom: '1.75rem' }}>
            {t.rich('celebrationBody', {
              course: course?.title ?? '',
              b: (chunks) => <strong style={{ color: '#f1f5f9' }}>{chunks}</strong>,
            })}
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
                    color: '#0f172a', padding: '0.85rem 1.5rem', borderRadius: 12,
                    fontWeight: 800, fontSize: '0.95rem',
                  }}
                >
                  <span aria-hidden="true">📥</span> {t('downloadCertificate')}
                </button>
                <a
                  href={`/verify/certificate/${certResult.certificate_number}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setShowCelebrationModal(false)}
                  style={{
                    background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)',
                    color: '#a5b4fc', padding: '0.75rem 1.5rem', borderRadius: 12,
                    fontWeight: 700, fontSize: '0.88rem', textDecoration: 'none',
                  }}
                >
                  {t('viewCredential')} <span aria-hidden="true">↗</span>
                </a>
              </>
            ) : (
              <button
                type="button"
                onClick={handleClaimCertificate}
                disabled={claimingCert}
                aria-busy={claimingCert}
                style={{
                  background: 'linear-gradient(135deg,#d4af37,#b58c28)', border: 'none',
                  color: '#0f172a', padding: '0.85rem 1.5rem', borderRadius: 12,
                  fontWeight: 800, fontSize: '0.95rem', cursor: claimingCert ? 'wait' : 'pointer',
                  opacity: claimingCert ? 0.7 : 1,
                }}
              >
                <span aria-hidden="true">🎓</span> {claimingCert ? t('generatingCertificate') : t('claimNow')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCelebrationModal(false)}
              style={{ background: 'transparent', border: 'none', color: '#cbd5e1', fontSize: '0.85rem', cursor: 'pointer', padding: '0.5rem' }}
            >
              {t('continueReviewing')}
            </button>
          </div>
        </div>
      </Dialog>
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
  const t = useTranslations('learn');
  return (
    <>
      {/* Header */}
      <div style={{ padding: '0.875rem 1rem', borderBottom: '1px solid rgba(255,255,255,0.05)', flexShrink: 0 }}>
        <h2 style={{ fontWeight: 700, fontSize: '0.85rem', color: '#f1f5f9', marginBottom: '0.5rem' }}>
          {t('courseContent')}
        </h2>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#94a3b8', marginBottom: '0.4rem' }}>
          <span>{t('completedCount', { done: progress?.completedLessons ?? 0, total: progress?.totalLessons ?? 0 })}</span>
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
                    type="button"
                    aria-expanded={!isCollapsed}
                    aria-controls={`learn-sec-${sec.id}`}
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
                      <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: 1 }}>
                        {t('completedCount', { done, total: sl.length })}
                      </div>
                    </div>
                    <span aria-hidden="true" style={{ color: '#94a3b8', fontSize: '0.7rem' }}>
                      {isCollapsed ? '▿' : '▾'}
                    </span>
                  </button>
                  <ul id={`learn-sec-${sec.id}`} hidden={isCollapsed} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                    {sl.map(l => (
                      <LessonRow
                        key={l.id} lesson={l}
                        active={activeLesson?.id === l.id}
                        progressMap={progress?.progressMap}
                        onClick={() => doLoadLesson(l)}
                      />
                    ))}
                  </ul>
                </div>
              );
            })}
            {unsectioned.length > 0 && (
              <div>
                <div style={{ padding: '0.5rem 1rem', background: 'rgba(255,255,255,0.01)', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                  <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 600 }}>{t('otherLessons')}</div>
                </div>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {unsectioned.map(l => (
                    <LessonRow
                      key={l.id} lesson={l}
                      active={activeLesson?.id === l.id}
                      progressMap={progress?.progressMap}
                      onClick={() => doLoadLesson(l)}
                    />
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {lessons.map(l => (
              <LessonRow
                key={l.id} lesson={l}
                active={activeLesson?.id === l.id}
                progressMap={progress?.progressMap}
                onClick={() => doLoadLesson(l)}
              />
            ))}
          </ul>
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
  const t = useTranslations('learn');
  const prog        = progressMap?.[lesson.id];
  const isCompleted = !!prog?.completed;
  const pct         = prog?.pct ?? 0;
  const isLocked    = !!lesson.is_locked && !isCompleted;

  const typeIcon: Record<string, string> = {
    video: '🎞', youtube: '▶', pdf: '📄', audio: '🎵', text: '📖', quiz: '❓', package: '🧩',
  };
  const icon = typeIcon[lesson.content_type] ?? '▶';

  const status = [isCompleted && t('statusCompleted'), isLocked && t('statusLocked')].filter(Boolean).join(', ');

  return (
    <li>
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'step' : undefined}
      aria-label={status ? `${lesson.title}, ${status}` : undefined}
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
      <div aria-hidden="true" style={{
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
          color: active ? '#f1f5f9' : isCompleted ? '#94a3b8' : '#cbd5e1',
          lineHeight: 1.4, overflow: 'hidden', textOverflow: 'ellipsis',
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
        }}>
          <span aria-hidden="true">{icon}</span> {lesson.title}
        </div>
        <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: 2, display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
          {lesson.duration_s && <span>{fmtDuration(lesson.duration_s)}</span>}
          {lesson.is_free_preview && (
            <span style={{ color: '#10b981', fontWeight: 700, fontSize: '0.65rem', border: '1px solid rgba(16,185,129,0.3)', padding: '0 3px', borderRadius: 3 }}>
              {t('free')}
            </span>
          )}
          {isLocked && <span>{t('locked')}: {t('lockedHint')}</span>}
          {lesson.is_required === false && <span>{t('optional')}: {t('optionalHint')}</span>}
        </div>
        {pct > 0 && !isCompleted && (
          <div style={{ marginTop: 4, height: 2, background: 'rgba(255,255,255,0.05)', borderRadius: 99, overflow: 'hidden' }}>
            <div style={{ width: `${pct}%`, height: '100%', background: '#6366f1', borderRadius: 99 }} />
          </div>
        )}
      </div>
    </button>
    </li>
  );
}

// ─── Auto-advance prompt ──────────────────────────────────────────────────────

function AutoAdvanceOverlay({ seconds, nextTitle, onCancel, onPlay }: {
  seconds: number;
  nextTitle?: string;
  onCancel: () => void;
  onPlay: () => void;
}) {
  const t = useTranslations('learn');
  return (
    <div
      role="region"
      aria-label={t('upNextIn', { seconds })}
      style={{
        position: 'absolute', inset: 0, zIndex: 50,
        background: 'rgba(7, 9, 15, 0.94)',
        backdropFilter: 'blur(8px)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        gap: '1.25rem', padding: '1.5rem', textAlign: 'center',
      }}
    >
      {/* Announced once, not every second (WCAG 4.1.3 without flooding the screen reader) */}
      <div aria-live="polite" style={{ fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: '#fde047', fontWeight: 800 }}>
        <span aria-hidden="true">{t('upNextIn', { seconds })}</span>
        <span className="sr-only">{t('upNextIn', { seconds: Math.ceil(seconds / 5) * 5 })}</span>
      </div>
      <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#f8fafc', maxWidth: 520, lineHeight: 1.3 }}>
        {nextTitle}
      </div>
      <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'center', marginTop: '0.5rem' }}>
        <button
          type="button"
          autoFocus
          onClick={onCancel}
          style={{
            background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)',
            color: '#cbd5e1', padding: '0.55rem 1.4rem', borderRadius: 10, fontWeight: 700,
            cursor: 'pointer', fontSize: '0.85rem',
          }}
        >
          {t('cancel')}
        </button>
        <button
          type="button"
          onClick={onPlay}
          style={{
            background: 'linear-gradient(135deg, #0c3b2e, #15805a)', border: 'none',
            color: '#fde047', padding: '0.55rem 1.6rem', borderRadius: 10, fontWeight: 700,
            cursor: 'pointer', fontSize: '0.85rem', boxShadow: '0 4px 16px rgba(12,59,46,0.45)',
          }}
        >
          {t('playNext')} <span aria-hidden="true">▶</span>
        </button>
      </div>
    </div>
  );
}


/** Data used by this lesson, and a quick data-saver switch (phase D). */
function DataSaverPill({
  info,
  onToggle,
}: {
  info: { on: boolean; mode: 'low' | 'audio'; mb: { standard: number; low: number; audio: number } | null };
  onToggle: () => void;
}) {
  const t = useTranslations('learn');
  const mb = info.mb ? (info.on ? (info.mode === 'audio' ? info.mb.audio : info.mb.low) : info.mb.standard) : null;
  return (
    <div style={{
      position: 'absolute', top: 8, insetInlineStart: 8, zIndex: 2, display: 'flex', gap: 8, alignItems: 'center',
      background: 'var(--card-bg)', color: 'var(--text-primary)', border: '1px solid var(--card-border)',
      borderRadius: 999, padding: '0.25rem 0.4rem 0.25rem 0.75rem', fontSize: '0.78rem',
    }}>
      {mb !== null && <span>{t('dataUse', { mb })}</span>}
      <button type="button" onClick={onToggle} aria-pressed={info.on}
        style={{ border: '1px solid var(--card-border)', background: 'var(--bg-surface)', color: 'var(--text-primary)', borderRadius: 999, padding: '0.2rem 0.6rem', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700 }}>
        {info.on ? t('dataSaverOn') : t('dataSaverOff')}
      </button>
    </div>
  );
}
