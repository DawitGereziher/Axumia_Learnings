'use client';

import React, { useEffect, useState, use } from 'react';
import Navbar from '@/components/Navbar';
import { authFetch } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

import ReviewList from '@/components/reviews/ReviewList';
import InstructorResponseForm from '@/components/reviews/InstructorResponseForm';
import AvatarUploader from '@/components/settings/AvatarUploader';
import DocumentUploader from '@/components/DocumentUploader';
import MaterialUploader, { UploadedMaterial } from '@/components/instructor/MaterialUploader';
import PackageButton from '@/components/instructor/PackageButton';
import LessonTracksEditor from '@/components/instructor/LessonTracksEditor';
import LessonEditForm, { API_CONTENT_TYPE, type LessonKind } from '@/components/instructor/LessonEditForm';
import VideoUploader from '@/components/instructor/VideoUploader';
import { responseError } from '@/lib/http';
import { Paperclip, FileText, Trash2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

export default function EditCoursePage({ params }: { params: Promise<{ id: string }> }) {
  const t = useTranslations('pages.instructorCoursesId');
  const resolvedParams = use(params);
  const courseId = resolvedParams.id;
  const router = useRouter();

  const [course, setCourse] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [publishing, setPublishing] = useState(false);

  // Course form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('0');
  const [status, setStatus] = useState('draft');
  const [level, setLevel] = useState('beginner');
  const [thumbnail, setThumbnail] = useState<string | null>(null);

  // New Lesson form state
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonDesc, setLessonDesc] = useState('');
  const [lessonPreview, setLessonPreview] = useState(false);
  const [lessonVideoKey, setLessonVideoKey] = useState('');
  const [lessonContentType, setLessonContentType] = useState('youtube');
  const [lessonYoutubeUrl, setLessonYoutubeUrl] = useState('');
  const [lessonExternalUrl, setLessonExternalUrl] = useState('');
  const [lessonEmbedCode, setLessonEmbedCode] = useState('');
  const [lessonSectionId, setLessonSectionId] = useState('');
  const [lessonDurationMin, setLessonDurationMin] = useState('');
  const [lessonDurationSec, setLessonDurationSec] = useState('');
  const [lessonRequiresProgress, setLessonRequiresProgress] = useState(true);
  const [addingLesson, setAddingLesson] = useState(false);
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  
  // Sections state
  const [sections, setSections] = useState<any[]>([]);
  const [showSectionForm, setShowSectionForm] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newSectionDesc, setNewSectionDesc] = useState('');
  
  // Materials state
  const [selectedLessonForMaterials, setSelectedLessonForMaterials] = useState<string | null>(null);
  const [selectedLessonForTracks, setSelectedLessonForTracks] = useState<string | null>(null);
  const [missingAlternatives, setMissingAlternatives] = useState<{ lesson_id: string; title: string; needs: string }[]>([]);
  const [showMaterialForm, setShowMaterialForm] = useState(false);
  const [materialTitle, setMaterialTitle] = useState('');
  const [materialType, setMaterialType] = useState('pdf');
  const [materialUrl, setMaterialUrl] = useState('');
  const [materialFileName, setMaterialFileName] = useState('');
  const [materialDownloadable, setMaterialDownloadable] = useState(true);
  const [materialPreview, setMaterialPreview] = useState(false);
  
  // Reviews state
  const [activeTab, setActiveTab] = useState<'content' | 'reviews'>('content');
  const [respondingToReview, setRespondingToReview] = useState<string | null>(null);

  const fetchCourse = async () => {
    try {
      const res = await authFetch(`/api/courses/${courseId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || t('couldNotFetchCourse'));
      setCourse(data);
      setTitle(data.title);
      setDescription(data.description);
      setPrice(data.price);
      setStatus(data.status);
      setLevel(data.level);
      setThumbnail(data.thumbnail || null);
      
      // Fetch sections
      const sectionsRes = await authFetch(`/api/courses/${courseId}/sections`);
      const sectionsData = await sectionsRes.json();
      if (sectionsRes.ok) setSections(sectionsData);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCourse();
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const msgParam = params.get('msg');
      if (msgParam) {
        setError(decodeURIComponent(msgParam));
      }
    }
  }, [courseId]);

  const handleUpdateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');
    try {
      const res = await authFetch(`/api/courses/${courseId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title, description, price: Number(price) || 0, level, thumbnail }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || t('couldNotUpdateCourse'));
      }

      // Handle status transitions
      if (status === 'published' && course?.status !== 'published') {
        const pubRes = await authFetch(`/api/courses/${courseId}/publish`, { method: 'POST' });
        if (!pubRes.ok) {
          const pubData = await pubRes.json().catch(() => ({}));
          throw new Error(pubData.message || t('courseDetailsSavedBut'));
        }
      }

      setMessage(t('courseUpdatedSuccessfully'));
      fetchCourse();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handlePublishCourse = async () => {
    setPublishing(true);
    setMessage('');
    setError('');
    try {
      setMissingAlternatives([]);
      const res = await authFetch(`/api/courses/${courseId}/publish`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok && data?.code === 'MEDIA_ALTERNATIVES_MISSING' && Array.isArray(data.lessons)) {
        setMissingAlternatives(data.lessons);
        return;
      }
      if (!res.ok) throw new Error(data.message || t('couldNotPublishCourse'));
      setMessage(t('coursePublishedSuccessfullyIt'));
      fetchCourse();
    } catch (err: any) {
      setError(err.message || t('publishingFailedPleaseMake'));
    } finally {
      setPublishing(false);
    }
  };

  const handleArchiveCourse = async () => {
    if (!confirm(t('areYouSureYou'))) return;
    setPublishing(true);
    setMessage('');
    setError('');
    try {
      const res = await authFetch(`/api/courses/${courseId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('couldNotArchiveCourse'));
      setMessage(t('courseUnpublishedAndMoved'));
      fetchCourse();
    } catch (err: any) {
      setError(err.message || t('archivingFailed'));
    } finally {
      setPublishing(false);
    }
  };

  const handleAddSection = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');
    try {
      const res = await authFetch(`/api/courses/${courseId}/sections`, {
        method: 'POST',
        body: JSON.stringify({ title: newSectionTitle, description: newSectionDesc }),
      });
      if (!res.ok) throw new Error(t('couldNotAddSection'));
      setMessage(t('sectionAddedSuccessfully'));
      setShowSectionForm(false);
      setNewSectionTitle('');
      setNewSectionDesc('');
      fetchCourse();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteSection = async (sectionId: string) => {
    if (!confirm(t('areYouSureYou2'))) return;
    try {
      const res = await authFetch(`/api/courses/sections/${sectionId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('couldNotDeleteSection'));
      setMessage(t('sectionDeleted'));
      fetchCourse();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingLesson(true);
    setMessage('');
    setError('');
    try {
      const lessonData: any = {
        title: lessonTitle,
        description: lessonDesc,
        is_free_preview: lessonPreview,
        content_type: API_CONTENT_TYPE[lessonContentType as LessonKind] ?? lessonContentType,
        requires_progress: lessonContentType === 'youtube' || lessonContentType === 'video',
      };

      // Duration in seconds
      const mins = parseInt(lessonDurationMin || '0', 10);
      const secs = parseInt(lessonDurationSec || '0', 10);
      const durationS = mins * 60 + secs;
      if (durationS > 0) lessonData.duration_s = durationS;

      if (lessonContentType === 'video') {
        if (!lessonVideoKey) throw new Error(t('uploadVideoFirst'));
        lessonData.video_key = lessonVideoKey;
      } else if (lessonContentType === 'youtube') {
        lessonData.youtube_url = lessonYoutubeUrl;
      } else if (lessonContentType === 'pdf') {
        lessonData.external_url = lessonExternalUrl;
      } else if (lessonContentType === 'link') {
        lessonData.external_url = lessonExternalUrl;
      } else if (lessonContentType === 'embedded') {
        lessonData.embed_code = lessonEmbedCode;
      }

      if (lessonSectionId) {
        lessonData.section_id = lessonSectionId;
      }

      const res = await authFetch(`/api/courses/${courseId}/lessons`, {
        method: 'POST',
        body: JSON.stringify(lessonData),
      });
      if (!res.ok) throw new Error(await responseError(res, t('couldNotAddLesson')));
      setMessage(t('lessonAddedSuccessfully'));
      setLessonTitle('');
      setLessonDesc('');
      setLessonPreview(false);
      setLessonVideoKey('');
      setLessonYoutubeUrl('');
      setLessonExternalUrl('');
      setLessonEmbedCode('');
      setLessonSectionId('');
      setLessonDurationMin('');
      setLessonDurationSec('');
      setLessonRequiresProgress(true);
      setLessonContentType('youtube');
      fetchCourse();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAddingLesson(false);
    }
  };

  const handleDeleteLesson = async (lessonId: string) => {
    if (!confirm(t('areYouSureYou3'))) return;
    try {
      const res = await authFetch(`/api/courses/lessons/${lessonId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('couldNotDeleteLesson'));
      setMessage(t('lessonDeleted'));
      fetchCourse();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAddMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');
    try {
      const res = await authFetch(`/api/courses/lessons/${selectedLessonForMaterials}/materials`, {
        method: 'POST',
        body: JSON.stringify({
          title: materialTitle,
          material_type: materialType,
          file_url: materialUrl,
          file_name: materialFileName,
          is_downloadable: materialDownloadable,
          is_free_preview: materialPreview,
        }),
      });
      if (!res.ok) throw new Error(t('couldNotAddMaterial'));
      setMessage(t('materialAddedSuccessfully'));
      setShowMaterialForm(false);
      setSelectedLessonForMaterials(null);
      setMaterialTitle('');
      setMaterialUrl('');
      setMaterialFileName('');
      fetchCourse();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteMaterial = async (materialId: string) => {
    if (!confirm(t('areYouSureYou4'))) return;
    try {
      const res = await authFetch(`/api/courses/materials/${materialId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('couldNotDeleteMaterial'));
      setMessage(t('materialDeleted'));
      fetchCourse();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDirectAddMaterial = async (lessonId: string, mat: UploadedMaterial) => {
    try {
      const res = await authFetch(`/api/courses/lessons/${lessonId}/materials`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mat),
      });
      if (!res.ok) throw new Error(t('couldNotAddMaterial'));
      setMessage(t('materialAttachedSuccessfully'));
      fetchCourse();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRespondToReview = (reviewId: string) => {
    setRespondingToReview(reviewId);
  };

  if (loading) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: 40, height: 40, borderRadius: '50%', border: '3px solid #6366f1', borderTopColor: 'transparent', animation: 'spin 0.8s linear infinite' }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </main>
    );
  }

  if (error && !course) {
    return (
      <main>
        <Navbar />
        <div className="container section" style={{ paddingTop: 120, textAlign: 'center' }}>
          <p style={{ color: '#fca5a5' }}>{error}</p>
        </div>
      </main>
    );
  }

  return (
    <main>
      <Navbar />
      <div style={{ paddingTop: '80px', minHeight: '100vh', background: 'radial-gradient(ellipse 60% 30% at 50% 0%, rgba(99,102,241,0.07) 0%, transparent 60%)' }}>
        <div className="container section" style={{ maxWidth: 960 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.4rem' }}>
                <h1 style={{ fontFamily: 'Outfit,sans-serif', fontWeight: 700, fontSize: '1.8rem', margin: 0 }}>
                  {t('manage')}{' '}<span className="gradient-text">{course.title}</span>
                </h1>
                <span style={{
                  background: course.status === 'published' ? 'rgba(16,185,129,0.15)' : course.status === 'archived' ? 'rgba(148,163,184,0.15)' : 'rgba(234,179,8,0.15)',
                  color: course.status === 'published' ? '#34d399' : course.status === 'archived' ? '#94a3b8' : '#facc15',
                  border: `1px solid ${course.status === 'published' ? 'rgba(16,185,129,0.3)' : course.status === 'archived' ? 'rgba(148,163,184,0.3)' : 'rgba(234,179,8,0.3)'}`,
                  borderRadius: 99, padding: '0.2rem 0.75rem', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase',
                }}>
                  ● {course.status}
                </span>
              </div>
              <p style={{ color: '#64748b', fontSize: '0.9rem', margin: 0 }}>{t('editCurriculumAttachResources')}</p>
            </div>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              {course.status !== 'published' ? (
                <button
                  type="button"
                  onClick={handlePublishCourse}
                  disabled={publishing}
                  className="btn-primary"
                  style={{ padding: '0.55rem 1.35rem', fontSize: '0.85rem', fontWeight: 700 }}
                >
                  {publishing ? t('publishing') : t('publishCourse')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleArchiveCourse}
                  disabled={publishing}
                  style={{
                    background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)',
                    color: '#f87171', borderRadius: 8, padding: '0.55rem 1.25rem', fontSize: '0.85rem',
                    fontWeight: 600, cursor: 'pointer',
                  }}
                >
                  {publishing ? '…' : t('unpublish')}
                </button>
              )}

              <button
                type="button"
                onClick={() => router.push(`/courses/${course.slug || course.id}`)}
                className="btn-ghost"
                style={{ fontSize: '0.85rem', padding: '0.55rem 1rem' }}
              >
                {t('previewAsStudent')}
              </button>
            </div>
          </div>

          {message && (
            <div role="status" style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)', borderRadius: 10, padding: '0.75rem 1rem', color: '#6ee7b7', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
              {message}
            </div>
          )}

          {error && (
            <div role="alert" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 10, padding: '0.75rem 1rem', color: '#fca5a5', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
              {error}
            </div>
          )}

          {missingAlternatives.length > 0 && (
            <div role="alert" style={{ background: 'rgba(234,179,8,0.1)', border: '1px solid rgba(234,179,8,0.35)', borderRadius: 10, padding: '0.75rem 1rem', color: '#fde68a', marginBottom: '1.5rem', fontSize: '0.88rem' }}>
              <p style={{ margin: '0 0 0.4rem' }}>{t('missingAlternatives')}</p>
              <ul style={{ margin: 0, paddingInlineStart: '1.2rem' }}>
                {missingAlternatives.map((m) => (
                  <li key={m.lesson_id}>
                    <button
                      type="button"
                      onClick={() => { setActiveTab('content'); setSelectedLessonForTracks(m.lesson_id); }}
                      style={{ background: 'none', border: 'none', padding: 0, color: '#fde68a', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}
                    >
                      {t('missingLesson', { title: m.title, needs: m.needs })}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Tab Navigation */}
          <div style={{ display: 'flex', gap: '1rem', marginBottom: '2rem' }}>
            <button
              onClick={() => setActiveTab('content')}
              style={{
                padding: '0.75rem 1.5rem',
                borderRadius: 8,
                background: activeTab === 'content' ? '#6366f1' : '#18181b',
                color: activeTab === 'content' ? '#fff' : '#9ca3af',
                border: activeTab === 'content' ? 'none' : '1px solid #374151',
                cursor: 'pointer',
                fontSize: '0.95rem',
                fontWeight: activeTab === 'content' ? 600 : 400,
              }}
            >
              {t('courseContent')}
            </button>
            <button
              onClick={() => setActiveTab('reviews')}
              style={{
                padding: '0.75rem 1.5rem',
                borderRadius: 8,
                background: activeTab === 'reviews' ? '#6366f1' : '#18181b',
                color: activeTab === 'reviews' ? '#fff' : '#9ca3af',
                border: activeTab === 'reviews' ? 'none' : '1px solid #374151',
                cursor: 'pointer',
                fontSize: '0.95rem',
                fontWeight: activeTab === 'reviews' ? 600 : 400,
              }}
            >
              {t('reviewsFeedback')}
            </button>
          </div>

          {activeTab === 'content' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              {/* Course Sections */}
              <div style={{ marginBottom: '2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                  <h2 style={{ fontSize: '1.2rem', fontWeight: 600 }}>{t('courseSections')}</h2>
                  <button 
                    onClick={() => setShowSectionForm(!showSectionForm)}
                    className="btn-primary"
                    style={{ fontSize: '0.85rem', padding: '0.5rem 1rem' }}
                  >
                    {showSectionForm ? t('cancel') : t('addSection')}
                  </button>
                </div>

                {showSectionForm && (
                  <form onSubmit={handleAddSection} className="card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
                    <input aria-label={t('sectionTitle')} 
                      className="input-field" 
                      placeholder={t('sectionTitle')} 
                      value={newSectionTitle}
                      onChange={e => setNewSectionTitle(e.target.value)}
                      style={{ marginBottom: '1rem' }}
                      required
                    />
                    <textarea aria-label={t('sectionDescriptionOptional')} 
                      className="input-field" 
                      placeholder={t('sectionDescriptionOptional')} 
                      rows={2}
                      value={newSectionDesc}
                      onChange={e => setNewSectionDesc(e.target.value)}
                      style={{ marginBottom: '1rem' }}
                    />
                    <button type="submit" className="btn-primary" style={{ fontSize: '0.85rem' }}>
                      {t('createSection')}
                    </button>
                  </form>
                )}

                {sections.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {sections.map((section: any) => (
                      <div key={section.id} className="card" style={{ padding: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{section.title}</div>
                          {section.description && <div style={{ color: '#64748b', fontSize: '0.8rem' }}>{section.description}</div>}
                        </div>
                        <button 
                          onClick={() => handleDeleteSection(section.id)}
                          style={{ background: 'none', border: 'none', color: '#fca5a5', cursor: 'pointer', fontSize: '0.8rem' }}
                        >
                          {t('delete')}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="glass" style={{ padding: '1.5rem', borderRadius: 10, textAlign: 'center', color: '#64748b', fontSize: '0.85rem' }}>
                    {t('noSectionsYetAdd')}
                  </div>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
                {/* Course details form */}
                <form onSubmit={handleUpdateCourse} className="card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  <h2 style={{ fontSize: '1.2rem', fontWeight: 600, borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.75rem' }}>{t('courseDetails')}</h2>

                  <div>
                    <AvatarUploader
                      label={t('courseThumbnailImageStored')}
                      currentUrl={thumbnail}
                      aspectRatio="16:9"
                      shape="rect"
                      folder="thumbnail"
                      onUpload={(key, publicUrl) => setThumbnail(publicUrl || key)}
                    />
                  </div>

                  <div>
                    <label htmlFor="courses-id-title" style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>{t('title')}</label>
                    <input id="courses-id-title" className="input-field" value={title} onChange={e => setTitle(e.target.value)} />
                  </div>

                  <div>
                    <label htmlFor="courses-id-description" style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>{t('description')}</label>
                    <textarea id="courses-id-description" className="input-field" rows={5} value={description} onChange={e => setDescription(e.target.value)} />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label htmlFor="courses-id-priceetb" style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>{t('priceEtb')}</label>
                      <input id="courses-id-priceetb" className="input-field" type="number" min="0" value={price} onChange={e => setPrice(e.target.value)} />
                    </div>
                    <div>
                      <label htmlFor="courses-id-publishstatus" style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>{t('publishStatus')}</label>
                      <select id="courses-id-publishstatus" className="input-field" value={status} onChange={e => setStatus(e.target.value)}>
                        <option value="draft">{t('draftHidden')}</option>
                        <option value="published">{t('publishedVisible')}</option>
                      </select>
                    </div>
                  </div>

                  <button type="submit" className="btn-primary" style={{ marginTop: '0.5rem' }}>
                    {t('saveCourseDetails')}
                  </button>
                </form>

                {/* Lessons section */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                  {/* Add lesson form */}
                  <form onSubmit={handleAddLesson} className="card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <h2 id="courses-id-addnewlesson-label" style={{ fontSize: '1.1rem', fontWeight: 600, borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.5rem' }}>{t('addNewLesson')}</h2>
                    
                    <input aria-labelledby="courses-id-addnewlesson-label" className="input-field" required placeholder={t('lessonTitle')} value={lessonTitle} onChange={e => setLessonTitle(e.target.value)} />
                    <textarea aria-label={t('briefLessonDescription')} className="input-field" placeholder={t('briefLessonDescription')} rows={2} value={lessonDesc} onChange={e => setLessonDesc(e.target.value)} />
                    
                    {/* Content Type Selection */}
                    <div>
                      <label htmlFor="courses-id-contenttype" style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>{t('contentType')}</label>
                      <select id="courses-id-contenttype" 
                        className="input-field" 
                        value={lessonContentType} 
                        onChange={e => setLessonContentType(e.target.value)}
                        style={{ marginBottom: '1rem' }}
                      >
                        <option value="youtube">{t('youtubeVideo')}</option>
                        <option value="video">{t('directUploadedVideo')}</option>
                        <option value="reading">{t('readingArticleLectureNotes')}</option>
                        <option value="pdf">{t('pdfDocumentLesson')}</option>
                        <option value="link">{t('externalUrl')}</option>
                        <option value="embedded">{t('embeddedContent')}</option>
                      </select>
                    </div>

                    {/* PDF Lesson Upload */}
                    {lessonContentType === 'pdf' && (
                      <div style={{ marginBottom: '1rem' }}>
                        <label style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>
                          {t('primaryPdfDocument')}
                        </label>
                        {lessonExternalUrl ? (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.6rem 0.8rem', background: 'rgba(99,102,241,0.1)', borderRadius: 8 }}>
                            <span style={{ fontSize: '0.82rem', color: '#818cf8', fontWeight: 600 }}>
                              {t('pdf', { splitPop: lessonExternalUrl.split('/').pop() ?? '' })}
                            </span>
                            <button aria-label={t('removeLink')}
                              type="button"
                              onClick={() => setLessonExternalUrl('')}
                              style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer' }}
                            >
                              ✕
                            </button>
                          </div>
                        ) : (
                          <MaterialUploader
                            label={t('uploadMainPdfDocument')}
                            allowedExtensions={['.pdf']}
                            onUploaded={(mat) => setLessonExternalUrl(mat.file_url)}
                          />
                        )}
                      </div>
                    )}

                    {/* YouTube URL (for YouTube content type) */}
                    {lessonContentType === 'youtube' && (
                      <div>
                        <label htmlFor="courses-id-youtubeurlunlistedvideo" style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>
                          {t('youtubeUrlUnlistedVideo')}
                        </label>
                        <input id="courses-id-youtubeurlunlistedvideo" 
                          className="input-field" 
                          placeholder="https://www.youtube.com/watch?v=..." 
                          value={lessonYoutubeUrl}
                          onChange={e => setLessonYoutubeUrl(e.target.value)}
                          style={{ marginBottom: '1rem' }}
                        />
                      </div>
                    )}

                    {/* External URL (for external content type) */}
                    {lessonContentType === 'link' && (
                      <div>
                        <label htmlFor="courses-id-externalurl" style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>
                          {t('externalUrl')}
                        </label>
                        <input id="courses-id-externalurl" 
                          className="input-field" 
                          placeholder="https://..." 
                          value={lessonExternalUrl}
                          onChange={e => setLessonExternalUrl(e.target.value)}
                          style={{ marginBottom: '1rem' }}
                        />
                      </div>
                    )}

                    {/* Embed Code (for embedded content type) */}
                    {lessonContentType === 'embedded' && (
                      <div>
                        <label htmlFor="courses-id-embedcode" style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>
                          {t('embedCode')}
                        </label>
                        <textarea id="courses-id-embedcode" 
                          className="input-field" 
                          placeholder={t('iframeIframe')} 
                          rows={3}
                          value={lessonEmbedCode}
                          onChange={e => setLessonEmbedCode(e.target.value)}
                          style={{ marginBottom: '1rem' }}
                        />
                      </div>
                    )}

                    {/* Uploaded video (I-05): the file goes to private storage and its key becomes video_key */}
                    {lessonContentType === 'video' && (
                      <div style={{ marginBottom: '1rem' }}>
                        <VideoUploader
                          currentKey={lessonVideoKey || null}
                          onUploaded={setLessonVideoKey}
                          onCleared={() => setLessonVideoKey('')}
                        />
                      </div>
                    )}

                    {/* Section selection */}
                    {sections.length > 0 && (
                      <div>
                        <label htmlFor="courses-id-addtosectionoptional" style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>
                          {t('addToSectionOptional')}
                        </label>
                        <select id="courses-id-addtosectionoptional" 
                          className="input-field" 
                          value={lessonSectionId}
                          onChange={e => setLessonSectionId(e.target.value)}
                          style={{ marginBottom: '1rem' }}
                        >
                          <option value="">{t('noSectionRootLevel')}</option>
                          {sections.map((section: any) => (
                            <option key={section.id} value={section.id}>{section.title}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Duration inputs */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                      <div>
                        <label htmlFor="courses-id-durationminutes" style={{ fontSize: '0.82rem', color: '#94a3b8', marginBottom: 4, display: 'block' }}>{t('durationMinutes')}</label>
                        <input id="courses-id-durationminutes" className="input-field" type="number" min="0" placeholder="e.g. 12" value={lessonDurationMin} onChange={e => setLessonDurationMin(e.target.value)} />
                      </div>
                      <div>
                        <label htmlFor="courses-id-seconds" style={{ fontSize: '0.82rem', color: '#94a3b8', marginBottom: 4, display: 'block' }}>{t('seconds')}</label>
                        <input id="courses-id-seconds" className="input-field" type="number" min="0" max="59" placeholder="e.g. 30" value={lessonDurationSec} onChange={e => setLessonDurationSec(e.target.value)} />
                      </div>
                    </div>
                    <p style={{ fontSize: '0.75rem', color: '#475569', marginTop: -8 }}>{t('enterVideoDurationSo')}</p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: '#94a3b8', cursor: 'pointer' }}>
                        <input type="checkbox" checked={lessonPreview} onChange={e => setLessonPreview(e.target.checked)} />
                        {t('availableAsFreePreview')}
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: '#94a3b8', cursor: 'pointer' }}>
                        <input type="checkbox" checked={lessonRequiresProgress} onChange={e => setLessonRequiresProgress(e.target.checked)} />
                        {t('requiresWatchProgressUncheck')}
                      </label>
                    </div>

                    <button type="submit" className="btn-primary" disabled={addingLesson} style={{ fontSize: '0.85rem' }}>
                      {addingLesson ? t('adding') : t('addLesson')}
                    </button>
                  </form>

                  {/* Lessons list */}
                  <div className="card" style={{ padding: '1.5rem' }}>
                    <h2 style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: '1rem' }}>
                      {t('courseLessons', { courseLessonsCount: course.lessons?.length || 0 })}
                    </h2>
                    
                    {!course.lessons?.length ? (
                      <div className="glass" style={{ padding: '1.5rem', borderRadius: 10, textAlign: 'center', color: '#64748b', fontSize: '0.85rem' }}>
                        {t('noLessonsYetAdd')}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                        {course.lessons.map((lesson: any, idx: number) => {
                          const dS = lesson.duration_s;
                          const durStr = dS ? `${Math.floor(dS/60)}:${(dS%60).toString().padStart(2,'0')}` : '';
                          const section = sections.find((s: any) => s.id === lesson.section_id);
                          const typeIcon = lesson.content_type === 'youtube' ? '▶' : lesson.content_type === 'video' ? '🎞' : lesson.content_type === 'pdf' ? '📄' : lesson.content_type === 'package' ? '🧩' : '▶';
                          return (
                          <div key={lesson.id} className="card" style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem', borderInlineStart: '3px solid rgba(99,102,241,0.3)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontWeight: 600, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                  <span style={{ fontSize: '0.75rem', color: '#475569' }}>{idx + 1}.</span>
                                  {typeIcon} {lesson.title}
                                  {lesson.is_free_preview && <span style={{ fontSize: '0.65rem', background: 'rgba(16,185,129,0.15)', color: '#10b981', border: '1px solid rgba(16,185,129,0.3)', borderRadius: 999, padding: '1px 6px' }}>{t('free')}</span>}
                                </div>
                                <div style={{ color: '#475569', fontSize: '0.75rem', marginTop: 3, display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                                  <span style={{ textTransform: 'capitalize' }}>{lesson.content_type}</span>
                                  {durStr && <span>⏱ {durStr}</span>}
                                  {section && <span>📂 {section.title}</span>}
                                  {!lesson.requires_progress && <span style={{ color: '#d4af37' }}>{t('reading')}</span>}
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                <button
                                  type="button"
                                  onClick={() => setSelectedLessonForMaterials(selectedLessonForMaterials === lesson.id ? null : lesson.id)}
                                  style={{
                                    padding: '0.4rem 0.8rem',
                                    borderRadius: 6,
                                    background: selectedLessonForMaterials === lesson.id ? '#4f46e5' : '#374151',
                                    color: '#fff',
                                    border: 'none',
                                    cursor: 'pointer',
                                    fontSize: '0.8rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                  }}
                                >
                                  <Paperclip size={13} /> {selectedLessonForMaterials === lesson.id ? t('close') : t('materials')}
                                </button>
                                <Link
                                  href={`/instructor/courses/${courseId}/quiz/${lesson.id}`}
                                  style={{
                                    padding: '0.4rem 0.8rem',
                                    borderRadius: 6,
                                    background: lesson.quiz ? 'rgba(16,185,129,0.15)' : 'rgba(255,255,255,0.06)',
                                    color: lesson.quiz ? '#34d399' : '#cbd5e1',
                                    border: `1px solid ${lesson.quiz ? 'rgba(16,185,129,0.35)' : 'rgba(255,255,255,0.12)'}`,
                                    cursor: 'pointer',
                                    fontSize: '0.8rem',
                                    textDecoration: 'none',
                                    fontWeight: 600,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                  }}
                                  title={lesson.quiz ? t('quizQsPass', { quizTitle: lesson.quiz.title ?? '', countQuestions: lesson.quiz._count?.questions ?? 0, passScore: lesson.quiz.pass_score ?? '' }) : t('createAQuizFor')}
                                >
                                  {lesson.quiz ? t('quizQs', { countQuestions: lesson.quiz._count?.questions ?? 0 }) : t('quiz')}
                                </Link>
                                {['video', 'youtube', 'audio'].includes(lesson.content_type) && (
                                  <button
                                    type="button"
                                    aria-expanded={selectedLessonForTracks === lesson.id}
                                    aria-controls={`tracks-${lesson.id}`}
                                    onClick={() => setSelectedLessonForTracks(selectedLessonForTracks === lesson.id ? null : lesson.id)}
                                    style={{ padding: '0.4rem 0.8rem', borderRadius: 6, background: selectedLessonForTracks === lesson.id ? '#4f46e5' : '#374151', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '0.8rem' }}
                                  >
                                    {t('captions')}
                                  </button>
                                )}
                                <PackageButton
                                  lessonId={lesson.id}
                                  hasPackage={lesson.content_type === 'package'}
                                  onChanged={(msg) => { setMessage(msg); fetchCourse(); }}
                                />
                                <button
                                  type="button"
                                  aria-expanded={editingLessonId === lesson.id}
                                  aria-controls={`edit-lesson-${lesson.id}`}
                                  onClick={() => setEditingLessonId(editingLessonId === lesson.id ? null : lesson.id)}
                                  style={{ padding: '0.4rem 0.8rem', borderRadius: 6, background: editingLessonId === lesson.id ? '#4f46e5' : '#374151', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '0.8rem' }}
                                >
                                  {editingLessonId === lesson.id ? t('close') : t('editLesson')}
                                </button>
                                <button 
                                  onClick={() => handleDeleteLesson(lesson.id)}
                                  style={{ background: 'none', border: 'none', color: '#fca5a5', cursor: 'pointer', fontSize: '0.8rem' }}
                                >
                                  {t('delete')}
                                </button>
                              </div>
                            </div>

                            {editingLessonId === lesson.id && (
                              <div id={`edit-lesson-${lesson.id}`}>
                                <LessonEditForm
                                  lesson={lesson}
                                  sections={sections}
                                  onSaved={(msg) => { setMessage(msg); setEditingLessonId(null); fetchCourse(); }}
                                  onCancel={() => setEditingLessonId(null)}
                                />
                              </div>
                            )}

                            {/* Attached Materials Chips */}
                            {lesson.materials && lesson.materials.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', paddingTop: '0.35rem', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                                {lesson.materials.map((mat: any) => (
                                  <div
                                    key={mat.id}
                                    style={{
                                      display: 'inline-flex', alignItems: 'center', gap: 5,
                                      padding: '3px 8px', borderRadius: 6,
                                      background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
                                      fontSize: '0.75rem', color: '#cbd5e1',
                                    }}
                                  >
                                    <FileText size={12} color="#818cf8" />
                                    <span>{mat.title}</span>
                                    {mat.file_size ? (
                                      <span style={{ color: '#64748b', fontSize: '0.7rem' }}>
                                        {t('mb', { fileSize: (mat.file_size / (1024 * 1024)).toFixed(1) })}
                                      </span>
                                    ) : null}
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteMaterial(mat.id)}
                                      style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: 0, marginInlineStart: 2 }}
                                      title={t('deleteMaterial')}
                                    >
                                      ×
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                            {selectedLessonForTracks === lesson.id && (
                              <div id={`tracks-${lesson.id}`} style={{ marginTop: '0.5rem', padding: '0.75rem', background: 'rgba(99,102,241,0.05)', borderRadius: 8, border: '1px solid rgba(99,102,241,0.2)' }}>
                                <LessonTracksEditor lessonId={lesson.id} contentType={lesson.content_type} onChanged={() => setMissingAlternatives((m) => m.filter((x) => x.lesson_id !== lesson.id))} />
                              </div>
                            )}

                            {/* Inline Material Uploader for this lesson */}
                            {selectedLessonForMaterials === lesson.id && (
                              <div style={{ marginTop: '0.5rem', padding: '0.75rem', background: 'rgba(99,102,241,0.05)', borderRadius: 8, border: '1px dashed rgba(99,102,241,0.3)' }}>
                                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#818cf8', marginBottom: '0.4rem' }}>
                                  {t('attachFileTo', { lessonTitle: lesson.title ?? '' })}
                                </div>
                                <MaterialUploader
                                  label={t('attachPdfWordDoc')}
                                  onUploaded={(mat) => handleDirectAddMaterial(lesson.id, mat)}
                                />
                              </div>
                            )}
                          </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Materials form (shown when lesson is selected) */}
                  {selectedLessonForMaterials && (
                    <form onSubmit={handleAddMaterial} className="card" style={{ padding: '1.5rem', border: '1px solid #6366f1' }}>
                      <h2 id="courses-id-addmaterialtolesson-label" style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: '1rem' }}>
                        {t('addMaterialToLesson')}
                      </h2>
                      
                      <input aria-labelledby="courses-id-addmaterialtolesson-label" 
                        className="input-field" 
                        placeholder={t('materialTitle')} 
                        value={materialTitle}
                        onChange={e => setMaterialTitle(e.target.value)}
                        style={{ marginBottom: '1rem' }}
                        required
                      />
                      
                      <div>
                        <label htmlFor="courses-id-materialtype" style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6, display: 'block' }}>{t('materialType')}</label>
                        <select id="courses-id-materialtype" 
                          className="input-field" 
                          value={materialType}
                          onChange={e => setMaterialType(e.target.value)}
                          style={{ marginBottom: '1rem' }}
                        >
                          <option value="pdf">{t('pdfDocument')}</option>
                          <option value="image">{t('image')}</option>
                          <option value="link">{t('externalLink')}</option>
                          <option value="other">{t('otherFile')}</option>
                        </select>
                      </div>
                      
                      {materialType === 'link' ? (
                        <input aria-label={t('externalLinkUrlHttps')} 
                          className="input-field" 
                          placeholder={t('externalLinkUrlHttps')} 
                          value={materialUrl}
                          onChange={e => setMaterialUrl(e.target.value)}
                          style={{ marginBottom: '1rem' }}
                          required
                        />
                      ) : (
                        <div style={{ marginBottom: '1rem' }}>
                          <DocumentUploader
                            label={t('uploadFileToPrivate')}
                            bucket="private"
                            folder="pdf"
                            onUpload={(key, name) => {
                              setMaterialUrl(key);
                              if (name) {
                                if (!materialFileName) setMaterialFileName(name);
                                if (!materialTitle) setMaterialTitle(name.replace(/\.[^/.]+$/, ''));
                              }
                            }}
                          />
                        </div>
                      )}
                      
                      <input aria-label={t('fileDisplayNameE')} 
                        className="input-field" 
                        placeholder={t('fileDisplayNameE')} 
                        value={materialFileName}
                        onChange={e => setMaterialFileName(e.target.value)}
                        style={{ marginBottom: '1rem' }}
                      />

                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: '#94a3b8', cursor: 'pointer' }}>
                        <input 
                          type="checkbox" 
                          checked={materialDownloadable} 
                          onChange={e => setMaterialDownloadable(e.target.checked)} 
                        />
                        {t('allowStudentsToDownload')}
                      </label>

                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: '#94a3b8', cursor: 'pointer' }}>
                        <input 
                          type="checkbox" 
                          checked={materialPreview} 
                          onChange={e => setMaterialPreview(e.target.checked)} 
                        />
                        {t('availableAsFreePreview')}
                      </label>

                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button type="submit" className="btn-primary" style={{ fontSize: '0.85rem' }}>
                          {t('addMaterial')}
                        </button>
                        <button 
                          type="button" 
                          onClick={() => {
                            setShowMaterialForm(false);
                            setSelectedLessonForMaterials(null);
                          }}
                          className="btn-ghost"
                          style={{ fontSize: '0.85rem' }}
                        >
                          {t('cancel')}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Materials list for selected lesson */}
                  {selectedLessonForMaterials && course.lessons?.find((l: any) => l.id === selectedLessonForMaterials)?.materials?.length > 0 && (
                    <div className="card" style={{ padding: '1.5rem' }}>
                      <h2 style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: '1rem' }}>
                        {t('lessonMaterials')}
                      </h2>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {course.lessons.find((l: any) => l.id === selectedLessonForMaterials)?.materials.map((material: any) => (
                          <div key={material.id} className="card" style={{ padding: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                              <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{material.title}</div>
                              <div style={{ color: '#64748b', fontSize: '0.8rem' }}>
                                {material.material_type} • {material.is_downloadable ? t('downloadable') : t('viewOnly')}
                              </div>
                            </div>
                            <button 
                              onClick={() => handleDeleteMaterial(material.id)}
                              style={{ background: 'none', border: 'none', color: '#fca5a5', cursor: 'pointer', fontSize: '0.8rem' }}
                            >
                              {t('delete')}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {/* Reviews Tab */}
          {activeTab === 'reviews' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div className="card" style={{ padding: '1.5rem', background: '#09090b', borderRadius: 12 }}>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 600, marginBottom: '1rem', color: '#fff' }}>
                  {t('studentReviewsFeedback')}
                </h2>
                <p style={{ color: '#64748b', fontSize: '0.9rem', marginBottom: '1rem' }}>
                  {t('respondToStudentReviews')}
                </p>
              </div>

              {respondingToReview && (
                <InstructorResponseForm
                  courseId={courseId}
                  reviewId={respondingToReview}
                  onResponseSubmitted={() => setRespondingToReview(null)}
                  onCancel={() => setRespondingToReview(null)}
                />
              )}

              <ReviewList
                courseId={courseId}
                showWriteReview={false}
                onWriteReview={() => {}}
                userHasReviewed={false}
              />
            </div>
          )}
        </div>
      </div>
    </main>
  );
}