'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { Award, XCircle, Calendar, User, BookOpen, ShieldCheck, ShieldAlert } from 'lucide-react';
import type { CertificateVerification } from '@/lib/api';
import { useTranslations, useFormatter } from 'next-intl';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function CertificateVerificationPage() {
  const format = useFormatter();
  const t = useTranslations('pages.verifyCertificateNumber');
  const params = useParams();
  const certNumber = params.number as string;

  const [certData, setCertData] = useState<CertificateVerification | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!certNumber) return;
    setLoading(true);

    fetch(`${API}/api/certificates/verify/${encodeURIComponent(certNumber)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(res)))
      .then((data) => setCertData(data))
      .catch(() => setErrorMsg(t('certificateNotFoundOr')))
      .finally(() => setLoading(false));
  }, [certNumber]);

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column' }}>
      <Navbar />

      <div style={{
        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
        paddingTop: 100, paddingBottom: 60, paddingInlineStart: '1rem', paddingInlineEnd: '1rem',
        background: 'radial-gradient(circle at 50% 30%, rgba(12,59,46,0.2) 0%, transparent 70%)',
      }}>
        <div style={{ maxWidth: 640, width: '100%' }}>

          {loading ? (
            <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--text-secondary)' }}>
              <Award size={48} className="animate-pulse" style={{ margin: '0 auto 1rem', color: 'var(--highlight-text)' }} />
              <p>{t('verifyingCertificateAuthenticity')}</p>
            </div>
          ) : errorMsg ? (
            <div style={{
              background: 'var(--card-bg)', border: '1px solid rgba(239,68,68,0.3)',
              borderRadius: 24, padding: '3rem 2rem', textAlign: 'center',
              boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
            }}>
              <XCircle size={56} color="var(--error)" style={{ margin: '0 auto 1.25rem' }} />
              <h2 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '0.75rem' }}>
                {t('invalidCertificate')}
              </h2>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginBottom: '1.5rem' }}>
                {errorMsg}
              </p>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {t('certificateId')}{' '}<code>{certNumber}</code>
              </div>
            </div>
          ) : certData ? (
            <div style={{
              background: 'var(--card-bg)',
              border: `1px solid ${certData.valid ? 'rgba(212,175,55,0.4)' : 'rgba(239,68,68,0.4)'}`,
              borderRadius: 24, padding: '3rem 2.5rem', position: 'relative', overflow: 'hidden',
              boxShadow: '0 25px 60px rgba(0,0,0,0.6)',
            }}>

              {/* Accent Header */}
              <div style={{
                position: 'absolute', top: 0, insetInlineStart: 0, insetInlineEnd: 0, height: 6,
                background: certData.valid
                  ? 'linear-gradient(90deg, #d4af37, #f59e0b, #34d399)'
                  : 'linear-gradient(90deg, #ef4444, #f97316)',
              }} />

              {/* Verified Badge */}
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1.5rem' }}>
                {certData.valid ? (
                  <div style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                    background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)',
                    padding: '0.4rem 1.1rem', borderRadius: 999, color: 'var(--success)',
                    fontSize: '0.85rem', fontWeight: 700,
                  }}>
                    <ShieldCheck size={18} />{' '}{t('validCertificate')}
                  </div>
                ) : (
                  <div style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                    background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)',
                    padding: '0.4rem 1.1rem', borderRadius: 999, color: 'var(--error)',
                    fontSize: '0.85rem', fontWeight: 700,
                  }}>
                    <ShieldAlert size={18} />
                    {certData.status === 'revoked' ? t('thisCertificateWasRevoked') : t('thisCertificateCouldNot')}
                  </div>
                )}
              </div>

              <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
                <h1 style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                  {t('certificateOfCompletion')}
                </h1>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
                  {t('issuedBy')}{' '}<strong>{certData.issuer_name}</strong>
                  {certData.course_version ? <>{' '}{t('courseVersion', { courseVersion: certData.course_version ?? '' })}</> : null}
                </p>
              </div>

              {/* Credential Attributes */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginBottom: '2.5rem' }}>

                <div style={{ background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <User size={24} color="var(--highlight-text)" />
                  <div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>{t('recipient')}</div>
                    <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)' }}>{certData.student_name}</div>
                  </div>
                </div>

                <div style={{ background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <BookOpen size={24} color="var(--success)" />
                  <div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>{t('courseCompleted')}</div>
                    <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)' }}>{certData.course_title}</div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div style={{ background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <Calendar size={20} color="var(--warning)" />
                    <div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>{t('issuedDate')}</div>
                      <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {format.dateTime(new Date(certData.issued_at), { year: 'numeric', month: 'short', day: 'numeric' })}
                      </div>
                    </div>
                  </div>

                  <div style={{ background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <Award size={20} color="var(--gold)" />
                    <div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>{t('certificateId2')}</div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 800, color: 'var(--gold)', fontFamily: 'monospace' }}>
                        {certData.certificate_number}
                      </div>
                    </div>
                  </div>
                </div>

              </div>

              {certData.status === 'revoked' && certData.revoked_at && (
                <p style={{ color: 'var(--error)', fontSize: '0.85rem', textAlign: 'center', marginBottom: '1.5rem' }}>
                  {t('revokedOn')}{' '}{format.dateTime(new Date(certData.revoked_at), { year: 'numeric', month: 'short', day: 'numeric' })}
                  {certData.revocation_reason === 'refunded' ? t('becauseTheCoursePurchase') : '.'}
                </p>
              )}

              {/* Footer Note */}
              <div style={{ borderTop: '1px solid var(--card-border)', paddingTop: '1.25rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8rem', lineHeight: 1.6 }}>
                {certData.valid
                  ? `${certData.issuer_name} confirms that this learner completed every required lesson and assessment of this course${certData.instructor_name ? `, taught by ${certData.instructor_name}` : ''}.`
                  : t('noLongerVouchesFor', { issuerName: certData.issuer_name ?? '' })}
                {certData.credential_url && (
                  <div style={{ marginTop: '0.75rem' }}>
                    {certData.signature_valid ? t('digitallySignedAsAn') : ''}
                    <a href={certData.credential_url} style={{ color: 'var(--info)' }}>{t('downloadTheSignedCredential')}</a>
                  </div>
                )}
              </div>

            </div>
          ) : null}

        </div>
      </div>

      <Footer />
    </div>
  );
}
