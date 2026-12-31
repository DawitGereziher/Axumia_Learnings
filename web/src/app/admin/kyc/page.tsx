'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Award, Calendar, Check, CheckCircle2, Copy, ExternalLink, Eye, FileText, MapPin, Phone, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { useModal } from '@/lib/useModal';
import { api, errMsg, useAdmin, NoteDialog, type KycProfile, type KycApplicationView } from '@/components/admin/shared';

/** Instructor identity checks: review, open the full application (audited), approve or reject. */
export default function AdminKycPage() {
  const tr = useTranslations('pages.admin');
  const ta = useTranslations('a11y');
  const { showToast, refreshCounts } = useAdmin();
  const [kyc, setKyc] = useState<KycProfile[]>([]);
  const [kycDialog, setKycDialog] = useState<{ profile: KycProfile; action: 'approved' | 'rejected' } | null>(null);
  const [kycBusy, setKycBusy] = useState(false);
  const [kycApps, setKycApps] = useState<Record<string, KycApplicationView>>({});
  const [kycOpening, setKycOpening] = useState<string | null>(null);
  const [kycFilter, setKycFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [docModal, setDocModal] = useState<{ url: string; title: string } | null>(null);
  const modalRef2 = useModal(!!(docModal), () => { setDocModal(null); });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const openKycApplication = async (profileId: string) => {
    setKycOpening(profileId);
    try {
      const data = (await api.get(`/kyc/${profileId}/application`)) as KycApplicationView;
      setKycApps((prev) => ({ ...prev, [profileId]: data }));
    } catch (e) {
      showToast(e instanceof Error ? e.message : tr('kycApplicationLoadFailed'), false);
    } finally {
      setKycOpening(null);
    }
  };

  const loadKyc = useCallback(async (filter: 'pending' | 'approved' | 'rejected' | 'all') => {
    try {
      let endpoint = '/kyc/pending';
      if (filter === 'all') endpoint = '/kyc/all';
      else if (filter !== 'pending') endpoint = `/kyc/all?status=${filter}`;
      const data = await api.get(endpoint);
      setKyc(data || []);
    } catch (e) { showToast(errMsg(e), false); }
  }, [showToast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { void loadKyc(kycFilter); }, [kycFilter, loadKyc]);

  const handleKycAction = async (note: string) => {
    if (!kycDialog) return;
    setKycBusy(true);
    try {
      await api.patch(`/kyc/${kycDialog.profile.id}`, { status: kycDialog.action, notes: note || undefined });
      showToast(tr('kycApplicationSuccessfully', { kycDialogAction: kycDialog.action ?? '' }));
      setKycDialog(null);
      loadKyc(kycFilter);
      refreshCounts();
    } catch (e) { showToast(errMsg(e), false); }
    finally { setKycBusy(false); }
  };

  return (
    <>
      {kycDialog && (
        <NoteDialog
          title={kycDialog.action === 'approved' ? tr('approveInstructorKyc') : tr('rejectInstructorKycApplication')}
          actionLabel={kycDialog.action === 'approved' ? 'Approve & Activate' : 'Reject Application'}
          actionColor={kycDialog.action === 'approved' ? '#10b981' : '#ef4444'}
          placeholder={kycDialog.action === 'approved'
            ? tr('approvalNoteOptional')
            : tr('specificRejectionReasonE')}
          onConfirm={handleKycAction}
          onCancel={() => setKycDialog(null)}
          busy={kycBusy}
        />
      )}

      {/* Document Inspection Lightbox Modal */}
      {docModal && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 700,
            background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(10px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem',
          }}
          onClick={() => setDocModal(null)}
        >
          <div ref={modalRef2} role="dialog" aria-modal="true"
            style={{
              background: 'var(--card-bg)', border: '1px solid var(--card-border)',
              borderRadius: 20, maxWidth: 880, width: '100%', maxHeight: '92vh',
              display: 'flex', flexDirection: 'column', overflow: 'hidden',
              boxShadow: '0 30px 90px rgba(0,0,0,0.8)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{
              padding: '1.1rem 1.5rem', borderBottom: '1px solid var(--card-border)',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            }}>
              <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <ShieldCheck size={18} color="var(--gold)" /> {docModal.title}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <a
                  href={docModal.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    padding: '0.4rem 0.8rem', borderRadius: 8, background: 'var(--overlay-2)',
                    color: 'var(--info)', fontSize: '0.8rem', textDecoration: 'none', fontWeight: 600,
                    display: 'flex', alignItems: 'center', gap: '0.35rem',
                  }}
                >
                  <ExternalLink size={14} />{' '}{tr('fullResolution')}
                </a>
                <button aria-label={ta('close')}
                  onClick={() => setDocModal(null)}
                  style={{
                    background: 'none', border: 'none', color: 'var(--text-secondary)',
                    fontSize: '1.25rem', cursor: 'pointer', padding: '0.2rem 0.5rem',
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
            <div style={{
              flex: 1, overflow: 'auto', padding: '1.5rem',
              display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)',
            }}>
              {docModal.url.match(/\.(pdf)($|\?)/i) ? (
                <iframe src={docModal.url} style={{ width: '100%', height: '65vh', border: 'none', borderRadius: 12 }} />
              ) : (
                <img
                  src={docModal.url}
                  alt={docModal.title}
                  style={{ maxWidth: '100%', maxHeight: '68vh', objectFit: 'contain', borderRadius: 12 }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {/* Header & Filter Controls */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          flexWrap: 'wrap', gap: '1rem',
          background: 'var(--card-bg)', border: '1px solid var(--card-border)',
          borderRadius: 16, padding: '1rem 1.25rem',
        }}>
          <div>
            <h2 style={{ fontWeight: 800, fontSize: '1.25rem', color: 'var(--text-primary)', margin: 0 }}>
              {tr('instructorIdentityVerificationKyc')}
            </h2>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '2px 0 0' }}>
              {tr('verifyEthiopianFaydaFan')}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {(['pending', 'approved', 'rejected', 'all'] as const).map(f => (
              <button
                key={f}
                onClick={() => setKycFilter(f)}
                style={{
                  padding: '0.45rem 0.9rem', borderRadius: 999, border: 'none',
                  background: kycFilter === f ? 'var(--gold)' : 'var(--overlay-2)',
                  color: kycFilter === f ? '#111111' : 'var(--text-secondary)',
                  fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer',
                  textTransform: 'capitalize', transition: 'all 0.15s',
                }}
              >
                {f === 'pending' ? tr('pendingReview') : f}
              </button>
            ))}
            <button
              onClick={() => loadKyc(kycFilter)}
              style={{
                background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
                color: 'var(--text-secondary)', borderRadius: 8, padding: '0.45rem 0.75rem',
                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem',
                fontSize: '0.8rem', fontWeight: 600,
              }}
            >
              <RefreshCw size={13} />{' '}{tr('refresh')}
            </button>
          </div>
        </div>

        {/* Applications List */}
        {kyc.length === 0 ? (
          <div style={{
            padding: '4rem 2rem', textAlign: 'center',
            background: 'var(--card-bg)', borderRadius: 18,
            border: '1px solid var(--card-border)', color: 'var(--text-muted)',
          }}>
            <ShieldCheck size={42} color="var(--text-secondary)" style={{ margin: '0 auto 1rem' }} />
            <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
              {tr('no')}{' '}{kycFilter === 'all' ? '' : kycFilter}{' '}{tr('kycApplicationsFound')}
            </div>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', maxWidth: 400, margin: '0 auto' }}>
              {tr('whenInstructorsSubmitTheir')}
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {kyc.map((p) => {
              const app = kycApps[p.id];
              const kd = app?.application || {};
              const fan = kd.fayda_fan_number || p.kyc?.fayda_masked || null;
              const tin = kd.tin_number || p.kyc?.tin_masked || null;
              const legalName = kd.legal_name || [p.user.first_name, p.user.last_name].filter(Boolean).join(' ').trim() || 'Instructor Applicant';
              const pv = app?.previews || {};
              const docs = {
                id_front: pv.id_front ? { url: pv.id_front } : undefined,
                id_back: pv.id_back ? { url: pv.id_back } : undefined,
                selfie: pv.selfie ? { url: pv.selfie } : undefined,
                certificate: pv.certificate ? { url: pv.certificate } : undefined,
              };

              return (
                <div
                  key={p.id}
                  style={{
                    background: 'var(--card-bg)',
                    border: `1px solid ${
                      p.kyc_status === 'submitted'
                        ? 'rgba(212,175,55,0.35)'
                        : p.kyc_status === 'approved'
                        ? 'rgba(16,185,129,0.25)'
                        : 'rgba(255,255,255,0.08)'
                    }`,
                    borderRadius: 20, padding: '1.75rem',
                    display: 'flex', flexDirection: 'column', gap: '1.25rem',
                    boxShadow: '0 8px 30px rgba(0,0,0,0.3)',
                  }}
                >
                  {/* Header: User Info & Actions */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <div style={{
                        width: 48, height: 48, borderRadius: '50%',
                        background: 'linear-gradient(135deg, #1e293b, #0f172a)',
                        border: '2px solid rgba(212,175,55,0.3)',
                        color: 'var(--gold)', fontWeight: 800, fontSize: '1.1rem',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}>
                        {(legalName[0] || 'I').toUpperCase()}
                      </div>

                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 800, fontSize: '1.15rem', color: 'var(--text-primary)' }}>
                            {legalName}
                          </span>
                          <span style={{
                            padding: '0.2rem 0.65rem', borderRadius: 999, fontSize: '0.72rem',
                            fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em',
                            background:
                              p.kyc_status === 'approved'
                                ? 'rgba(16,185,129,0.18)'
                                : p.kyc_status === 'rejected'
                                ? 'rgba(239,68,68,0.18)'
                                : 'rgba(245,158,11,0.18)',
                            color:
                              p.kyc_status === 'approved'
                                ? 'var(--success)'
                                : p.kyc_status === 'rejected'
                                ? 'var(--error)'
                                : 'var(--warning)',
                            border: `1px solid ${
                              p.kyc_status === 'approved'
                                ? 'rgba(16,185,129,0.4)'
                                : p.kyc_status === 'rejected'
                                ? 'rgba(239,68,68,0.4)'
                                : 'rgba(245,158,11,0.4)'
                            }`,
                          }}>
                            {p.kyc_status === 'submitted' ? tr('underReview') : p.kyc_status}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginTop: 4, flexWrap: 'wrap', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                          <span>✉ {p.user.email}</span>
                          {kd.phone && (
                            <a href={`tel:${kd.phone}`} style={{ color: 'var(--info)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                              <Phone size={13} /> {kd.phone}
                            </a>
                          )}
                          {(kd.region || kd.residential_address) && (
                            <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', color: 'var(--text-secondary)' }}>
                              <MapPin size={13} color="var(--gold)" /> {[kd.region, kd.residential_address].filter(Boolean).join(', ')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      {!app && (
                        <button
                          onClick={() => openKycApplication(p.id)}
                          disabled={kycOpening === p.id}
                          style={{
                            padding: '0.55rem 1.1rem', borderRadius: 10,
                            background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
                            color: 'var(--text-primary)', fontWeight: 700, cursor: 'pointer',
                            fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem',
                          }}
                        >
                          <Eye size={15} />{' '}{kycOpening === p.id ? tr('kycApplicationOpening') : tr('kycShowApplication')}
                        </button>
                      )}
                      <button
                        onClick={() => setKycDialog({ profile: p, action: 'approved' })}
                        style={{
                          padding: '0.55rem 1.25rem', borderRadius: 10,
                          background: '#10b981', border: 'none',
                          color: '#ffffff', fontWeight: 700, cursor: 'pointer',
                          fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem',
                          boxShadow: '0 4px 12px rgba(16,185,129,0.25)',
                        }}
                      >
                        <CheckCircle2 size={15} />{' '}{tr('approveInstructor')}
                      </button>
                      <button
                        onClick={() => setKycDialog({ profile: p, action: 'rejected' })}
                        style={{
                          padding: '0.55rem 1.1rem', borderRadius: 10,
                          background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)',
                          color: 'var(--error)', fontWeight: 700, cursor: 'pointer',
                          fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem',
                        }}
                      >
                        <XCircle size={15} />{' '}{tr('reject')}
                      </button>
                    </div>
                  </div>

                  {/* Highlighted Fayda FAN & National Identification Banner */}
                  <div style={{
                    background: 'var(--overlay-1)',
                    border: '1px solid var(--card-border)',
                    borderRadius: 14, padding: '1rem 1.25rem',
                    display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center',
                  }}>
                    {/* Fayda FAN Badge */}
                    <div style={{
                      display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                      background: fan ? 'rgba(212, 175, 55, 0.12)' : 'rgba(255,255,255,0.04)',
                      border: `1px solid ${fan ? 'rgba(212, 175, 55, 0.35)' : 'rgba(255,255,255,0.08)'}`,
                      borderRadius: 10, padding: '0.4rem 0.85rem',
                    }}>
                      <span>🇪🇹</span>
                      <span style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--gold)', textTransform: 'uppercase' }}>
                        {tr('faydaFan')}
                      </span>
                      <span style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '0.04em' }}>
                        {fan || tr('notProvided')}
                      </span>
                      {app && fan && (
                        <button
                          onClick={() => copyToClipboard(fan, `fan-${p.id}`)}
                          title={tr('copyFaydaAccessNumber')}
                          style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 2, display: 'flex', alignItems: 'center' }}
                        >
                          {copiedKey === `fan-${p.id}` ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                        </button>
                      )}
                    </div>

                    {/* TIN Badge */}
                    {tin && (
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                        background: 'rgba(99, 102, 241, 0.12)', border: '1px solid rgba(99, 102, 241, 0.35)',
                        borderRadius: 10, padding: '0.4rem 0.85rem',
                      }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--info)', textTransform: 'uppercase' }}>
                          {tr('taxpayerIdTin')}
                        </span>
                        <span style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                          {tin}
                        </span>
                        {app && <button
                          onClick={() => copyToClipboard(tin, `tin-${p.id}`)}
                          title={tr('copyTin')}
                          style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 2, display: 'flex', alignItems: 'center' }}
                        >
                          {copiedKey === `tin-${p.id}` ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                        </button>}
                      </div>
                    )}

                    {/* ID Document Type & Number */}
                    <div style={{
                      display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                      background: 'var(--overlay-1)', borderRadius: 10, padding: '0.4rem 0.8rem',
                      fontSize: '0.8rem', color: 'var(--text-secondary)',
                    }}>
                      <FileText size={14} color="var(--info)" />
                      <strong style={{ color: 'var(--text-primary)' }}>{kd.id_type || tr('nationalId')}</strong>
                      {kd.id_number && <span>· #{kd.id_number}</span>}
                      {kd.id_expiry && <span>{tr('exp', { idExpiry: kd.id_expiry ?? '' })}</span>}
                    </div>

                    {(p.kyc?.shared_with_profiles?.length ?? 0) > 0 && (
                      <div role="note" style={{ fontSize: '0.8rem', color: 'var(--warning)', fontWeight: 700 }}>
                        {tr('kycSharedNumbers', { count: p.kyc!.shared_with_profiles.length })}
                      </div>
                    )}
                    {!app && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{tr('kycMaskedHint')}</div>
                    )}
                    {/* DOB & Gender */}
                    {(kd.date_of_birth || kd.gender) && (
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                        background: 'var(--overlay-1)', borderRadius: 10, padding: '0.4rem 0.8rem',
                        fontSize: '0.8rem', color: 'var(--text-secondary)',
                      }}>
                        <Calendar size={14} color="var(--warning)" />
                        <span>{tr('dob', { nA: kd.date_of_birth || 'N/A', notSpecified: kd.gender || 'Not specified' })}</span>
                      </div>
                    )}

                    {/* Academic Qualification */}
                    {(kd.education_level || kd.institution) && (
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                        background: 'var(--overlay-1)', borderRadius: 10, padding: '0.4rem 0.8rem',
                        fontSize: '0.8rem', color: 'var(--text-secondary)',
                      }}>
                        <Award size={14} color="#a855f7" />
                        <span>{kd.education_level || tr('degree')} {kd.institution ? `— ${kd.institution}` : ''}</span>
                      </div>
                    )}
                  </div>

                  {/* Document Inspection Gallery */}
                  <div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      <ShieldCheck size={14} color="var(--gold)" />{' '}{tr('officialVerificationDocumentsBiometric')}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                      {/* Front ID Card */}
                      <div style={{
                        background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
                        borderRadius: 12, padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.5rem',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--success)' }}>
                            {tr('idFaydaFront')}
                          </span>
                          {docs.id_front?.url && (
                            <button
                              onClick={() => setDocModal({ url: docs.id_front!.url!, title: `${legalName} — National ID Front` })}
                              style={{ background: 'none', border: 'none', color: 'var(--info)', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 3 }}
                            >
                              <Eye size={12} />{' '}{tr('inspect')}
                            </button>
                          )}
                        </div>
                        {docs.id_front?.url ? (
                          <div role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                            onClick={() => setDocModal({ url: docs.id_front!.url!, title: `${legalName} — National ID Front` })}
                            style={{ height: 110, borderRadius: 8, overflow: 'hidden', background: 'var(--bg-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                          >
                            <img src={docs.id_front.url} alt={tr('idFront')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          </div>
                        ) : (
                          <div style={{ height: 110, borderRadius: 8, background: 'var(--overlay-1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            {tr('notUploaded')}
                          </div>
                        )}
                      </div>

                      {/* Back ID Card */}
                      <div style={{
                        background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
                        borderRadius: 12, padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.5rem',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--info)' }}>
                            {tr('idFaydaBack')}
                          </span>
                          {docs.id_back?.url && (
                            <button
                              onClick={() => setDocModal({ url: docs.id_back!.url!, title: `${legalName} — National ID Back` })}
                              style={{ background: 'none', border: 'none', color: 'var(--info)', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 3 }}
                            >
                              <Eye size={12} />{' '}{tr('inspect')}
                            </button>
                          )}
                        </div>
                        {docs.id_back?.url ? (
                          <div role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                            onClick={() => setDocModal({ url: docs.id_back!.url!, title: `${legalName} — National ID Back` })}
                            style={{ height: 110, borderRadius: 8, overflow: 'hidden', background: 'var(--bg-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                          >
                            <img src={docs.id_back.url} alt={tr('idBack')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          </div>
                        ) : (
                          <div style={{ height: 110, borderRadius: 8, background: 'var(--overlay-1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            {tr('notUploaded')}
                          </div>
                        )}
                      </div>

                      {/* Verification Selfie */}
                      <div style={{
                        background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
                        borderRadius: 12, padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.5rem',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--warning)' }}>
                            {tr('verificationSelfie')}
                          </span>
                          {docs.selfie?.url && (
                            <button
                              onClick={() => setDocModal({ url: docs.selfie!.url!, title: `${legalName} — Verification Selfie` })}
                              style={{ background: 'none', border: 'none', color: 'var(--info)', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 3 }}
                            >
                              <Eye size={12} />{' '}{tr('inspect')}
                            </button>
                          )}
                        </div>
                        {docs.selfie?.url ? (
                          <div role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                            onClick={() => setDocModal({ url: docs.selfie!.url!, title: `${legalName} — Verification Selfie` })}
                            style={{ height: 110, borderRadius: 8, overflow: 'hidden', background: 'var(--bg-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                          >
                            <img src={docs.selfie.url} alt={tr('verificationSelfie2')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          </div>
                        ) : (
                          <div style={{ height: 110, borderRadius: 8, background: 'var(--overlay-1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            {tr('notUploaded')}
                          </div>
                        )}
                      </div>

                      {/* Certificate / Degree */}
                      <div style={{
                        background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
                        borderRadius: 12, padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.5rem',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--gold)' }}>
                            {tr('degreeCertificate')}
                          </span>
                          {docs.certificate?.url && (
                            <button
                              onClick={() => setDocModal({ url: docs.certificate!.url!, title: `${legalName} — Degree / Certificate` })}
                              style={{ background: 'none', border: 'none', color: 'var(--info)', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 3 }}
                            >
                              <Eye size={12} />{' '}{tr('inspect')}
                            </button>
                          )}
                        </div>
                        {docs.certificate?.url ? (
                          <div role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                            onClick={() => setDocModal({ url: docs.certificate!.url!, title: `${legalName} — Degree / Certificate` })}
                            style={{ height: 110, borderRadius: 8, overflow: 'hidden', background: 'var(--bg-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                          >
                            {docs.certificate.url.match(/\.pdf($|\?)/i) ? (
                              <div style={{ color: 'var(--gold)', textAlign: 'center', padding: '0.5rem' }}>
                                <FileText size={32} style={{ margin: '0 auto 4px' }} />
                                <span style={{ fontSize: '0.75rem' }}>{tr('viewPdfDocument')}</span>
                              </div>
                            ) : (
                              <img src={docs.certificate.url} alt={tr('certificate')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            )}
                          </div>
                        ) : (
                          <div style={{ height: 110, borderRadius: 8, background: 'var(--overlay-1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            {tr('notUploaded')}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Extra Documents Link Bar if any */}
                  {p.signedKycDocs && p.signedKycDocs.length > 0 && (
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', paddingTop: '0.25rem' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{tr('allAttachedFiles')}</span>
                      {p.signedKycDocs.map((doc, idx) => (
                        <button
                          key={idx}
                          onClick={() => doc.url && setDocModal({ url: doc.url, title: `Document #${idx + 1}` })}
                          style={{
                            padding: '0.35rem 0.75rem', borderRadius: 8,
                            background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
                            color: 'var(--info)', fontSize: '0.75rem', cursor: 'pointer', fontWeight: 600,
                            display: 'flex', alignItems: 'center', gap: '0.3rem',
                          }}
                        >
                          {tr('file', { idx: idx + 1 })}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Applicant Notes / Qualifications */}
                  {(kd.notes || p.bio) && (
                    <div style={{ background: 'var(--overlay-1)', borderRadius: 10, padding: '0.85rem 1rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      <strong style={{ color: 'var(--text-secondary)' }}>{tr('applicantStatement')}{' '}</strong>
                      {kd.notes || p.bio}
                    </div>
                  )}

                  {/* Rejection Feedback Note if previously rejected */}
                  {p.kyc_rejection_reason && (
                    <div style={{
                      background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.25)',
                      borderRadius: 10, padding: '0.75rem 1rem', fontSize: '0.82rem', color: 'var(--error)',
                    }}>
                      <strong>{tr('previousReviewFeedback')}{' '}</strong> {p.kyc_rejection_reason}
                      {p.kyc_reviewed_by && <span style={{ color: 'var(--text-secondary)', marginInlineStart: '0.5rem' }}>{tr('by', { reviewedBy: p.kyc_reviewed_by ?? '' })}</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
