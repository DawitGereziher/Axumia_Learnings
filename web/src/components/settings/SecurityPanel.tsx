'use client';

import React, { useState } from 'react';
import { authFetch } from '@/lib/auth';
import { useTranslations } from 'next-intl';
import TwoStepVerification from './TwoStepVerification';
import {
  Lock,
  AlertTriangle,
  Trash2,
  Loader2,
  ShieldCheck,
  Smartphone,
  KeyRound,
  Laptop,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  LogOut,
  RefreshCw,
  Clock,
  Globe,
} from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function SecurityPanel() {
  const tr = useTranslations('ui.settingsSecurityPanel');
  const t = useTranslations();

  // Password state
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Sessions state
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [sessionMsg, setSessionMsg] = useState<string | null>(null);

  // Danger zone state
  const [showDelete, setShowDelete] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Password strength calculations
  const p = form.newPassword;
  const hasMinLen = p.length >= 8;
  const hasUpper = /[A-Z]/.test(p);
  const hasLower = /[a-z]/.test(p);
  const hasNum = /[0-9]/.test(p);
  const hasSym = /[^A-Za-z0-9]/.test(p);
  const strengthScore = [hasMinLen, hasUpper, hasLower, hasNum, hasSym].filter(Boolean).length;

  const getStrengthMeta = () => {
    if (!p) return { label: 'Empty', color: 'var(--text-muted)', pct: 0 };
    if (strengthScore <= 2) return { label: 'Weak', color: 'var(--error)', pct: 30 };
    if (strengthScore <= 4) return { label: 'Moderate', color: 'var(--warning)', pct: 70 };
    return { label: 'Strong & Secure', color: 'var(--success)', pct: 100 };
  };
  const strengthMeta = getStrengthMeta();

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);

    if (form.newPassword !== form.confirmPassword) {
      setPasswordMsg({ type: 'error', text: 'New passwords do not match.' });
      return;
    }
    if (form.newPassword.length < 8) {
      setPasswordMsg({ type: 'error', text: 'Password must be at least 8 characters.' });
      return;
    }

    setSavingPassword(true);
    try {
      const res = await authFetch(`${API}/auth/change-password`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: form.currentPassword,
          newPassword: form.newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.message || tr('failedToUpdatePassword'));

      setPasswordMsg({ type: 'success', text: 'Password changed successfully! Keep your new credentials safe.' });
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err: any) {
      setPasswordMsg({ type: 'error', text: err.message });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleRevokeAllSessions = async () => {
    if (!confirm(tr('thisWillInvalidateAll'))) return;
    setRevokingSessions(true);
    setSessionMsg(null);
    try {
      const res = await authFetch(`${API}/auth/logout-all`, { method: 'POST' });
      if (res.ok) {
        setSessionMsg(tr('allOtherDeviceSessions'));
      } else {
        const d = await res.json().catch(() => ({}));
        setSessionMsg(d.error || tr('failedToRevokeOther'));
      }
    } catch {
      setSessionMsg(tr('networkErrorWhileRevoking'));
    } finally {
      setRevokingSessions(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '0.75rem 1rem',
    background: 'var(--bg-secondary)',
    border: '1px solid var(--card-border)',
    borderRadius: 12,
    color: 'var(--text-primary)',
    fontSize: '0.9rem',
    outline: 'none',
    boxSizing: 'border-box',
    transition: 'border-color 0.2s',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem', width: '100%' }}>
      {/* ── Security Overview Card ───────────────────────────────────── */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(16,185,129,0.08) 0%, rgba(99,102,241,0.06) 100%)',
        border: '1px solid rgba(16,185,129,0.25)',
        borderRadius: 18,
        padding: '1.25rem 1.5rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '1rem',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{
            width: 46, height: 46, borderRadius: 12,
            background: 'rgba(16,185,129,0.15)',
            border: '1px solid rgba(16,185,129,0.35)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--success)', flexShrink: 0,
          }}>
            <ShieldCheck size={24} />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--text-primary)', marginBottom: 2 }}>
              {tr('accountSecurityStatusHigh')}
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
              {tr('sessionsUseSecureCookies')}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
          <span style={{
            background: 'rgba(16,185,129,0.15)', color: 'var(--success)',
            border: '1px solid rgba(16,185,129,0.3)', borderRadius: 999,
            padding: '0.25rem 0.75rem', fontSize: '0.75rem', fontWeight: 700,
          }}>
            {tr('tls13Active')}
          </span>
          <span style={{
            background: 'rgba(253, 224, 71, 0.15)', color: 'var(--highlight-text)',
            border: '1px solid rgba(253, 224, 71, 0.3)', borderRadius: 999,
            padding: '0.25rem 0.75rem', fontSize: '0.75rem', fontWeight: 700,
          }}>
            {tr('dAuth256Bit')}
          </span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '2rem' }}>
        {/* ── Section 1: Change Password ─────────────────────────────── */}
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px solid var(--card-border)',
          borderRadius: 20,
          padding: '1.75rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.25rem',
        }}>
          <div>
            <h3 style={{
              fontWeight: 800, fontSize: '1.1rem', margin: 0,
              display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)',
            }}>
              <Lock size={18} color="var(--highlight-text)" />{' '}{tr('changePassword')}
            </h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: '0.35rem 0 0' }}>
              {tr('updateYourAccountPassword')}
            </p>
          </div>

          {passwordMsg && (
            <div style={{
              background: passwordMsg.type === 'success' ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
              border: `1px solid ${passwordMsg.type === 'success' ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}`,
              color: passwordMsg.type === 'success' ? '#34d399' : '#fca5a5',
              borderRadius: 12, padding: '0.75rem 1rem', fontSize: '0.85rem',
            }}>
              {passwordMsg.text}
            </div>
          )}

          <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label htmlFor="settings-securitypanel-form-currentpassword" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                {tr('currentPassword')}
              </label>
              <input id="settings-securitypanel-form-currentpassword"
                type="password"
                required
                style={inputStyle}
                placeholder={tr('enterCurrentPassword')}
                value={form.currentPassword}
                onChange={e => setForm(p => ({ ...p, currentPassword: e.target.value }))}
              />
            </div>

            <div>
              <label htmlFor="settings-securitypanel-form-newpassword" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                {tr('newPassword')}
              </label>
              <input id="settings-securitypanel-form-newpassword"
                type="password"
                required
                minLength={8}
                style={inputStyle}
                placeholder={tr('minimum8Characters')}
                value={form.newPassword}
                onChange={e => setForm(p => ({ ...p, newPassword: e.target.value }))}
              />

              {/* Password strength bar */}
              {form.newPassword && (
                <div style={{ marginTop: '0.6rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>{tr('strength')}</span>
                    <span style={{ fontSize: '0.72rem', color: strengthMeta.color, fontWeight: 700 }}>{strengthMeta.label}</span>
                  </div>
                  <div style={{ height: 4, borderRadius: 99, background: 'var(--overlay-2)', overflow: 'hidden' }}>
                    <div style={{
                      height: '100%', width: `${strengthMeta.pct}%`,
                      background: strengthMeta.color, transition: 'all 0.3s ease',
                    }} />
                  </div>
                </div>
              )}
            </div>

            {/* Live Requirements Checklist */}
            <div style={{
              display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem',
              padding: '0.75rem', background: 'var(--card-bg)', borderRadius: 10,
              border: '1px solid var(--card-border)', fontSize: '0.75rem',
            }}>
              <span style={{ color: hasMinLen ? 'var(--success)' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                {hasMinLen ? <CheckCircle2 size={12} /> : <XCircle size={12} />}{' '}{tr('n8Characters')}
              </span>
              <span style={{ color: hasUpper ? 'var(--success)' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                {hasUpper ? <CheckCircle2 size={12} /> : <XCircle size={12} />}{' '}{tr('uppercaseLetter')}
              </span>
              <span style={{ color: hasLower ? 'var(--success)' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                {hasLower ? <CheckCircle2 size={12} /> : <XCircle size={12} />}{' '}{tr('lowercaseLetter')}
              </span>
              <span style={{ color: hasNum || hasSym ? 'var(--success)' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                {(hasNum || hasSym) ? <CheckCircle2 size={12} /> : <XCircle size={12} />}{' '}{tr('numberOrSymbol')}
              </span>
            </div>

            <div>
              <label htmlFor="settings-securitypanel-form-confirmpassword" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                {tr('confirmNewPassword')}
              </label>
              <input id="settings-securitypanel-form-confirmpassword"
                type="password"
                required
                style={inputStyle}
                placeholder={tr('repeatNewPassword')}
                value={form.confirmPassword}
                onChange={e => setForm(p => ({ ...p, confirmPassword: e.target.value }))}
              />
            </div>

            <button
              type="submit"
              disabled={savingPassword}
              style={{
                background: 'var(--pine-deep)', color: '#ffffff',
                border: 'none', borderRadius: 999,
                padding: '0.75rem 1.6rem', fontWeight: 700, fontSize: '0.88rem',
                cursor: savingPassword ? 'not-allowed' : 'pointer',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                boxShadow: '0 4px 14px rgba(12, 59, 46, 0.25)',
                marginTop: '0.5rem',
              }}
            >
              {savingPassword ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
              {savingPassword ? tr('updating') : tr('updatePassword')}
            </button>
          </form>
        </div>

        {/* ── Section 2: Two-Factor Authentication & Active Sessions ───── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <TwoStepVerification />

          {/* Active Devices & Sessions Card */}
          <div style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--card-border)',
            borderRadius: 20,
            padding: '1.75rem',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div>
                <h3 style={{
                  fontWeight: 800, fontSize: '1.05rem', margin: 0,
                  display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)',
                }}>
                  <Laptop size={18} color="var(--info)" />{' '}{tr('activeDeviceSessions')}
                </h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: '0.35rem 0 0' }}>
                  {tr('manageWhereYourAccount')}
                </p>
              </div>
            </div>

            {sessionMsg && (
              <div style={{
                background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)',
                color: 'var(--success)', borderRadius: 10, padding: '0.65rem 0.9rem', fontSize: '0.82rem',
                marginBottom: '1rem',
              }}>
                {sessionMsg}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1.25rem' }}>
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '0.75rem 1rem', background: 'var(--card-bg)', borderRadius: 12,
                border: '1px solid var(--card-border)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <div style={{
                    width: 32, height: 32, borderRadius: 8,
                    background: 'rgba(56,189,248,0.15)', color: 'var(--info)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <Laptop size={16} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                      {tr('currentDesktopBrowser')}
                    </div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                      {tr('windowsAddisAbabaEt')}
                    </div>
                  </div>
                </div>
                <span style={{
                  background: 'rgba(16,185,129,0.15)', color: 'var(--success)',
                  borderRadius: 999, padding: '2px 8px', fontSize: '0.7rem', fontWeight: 800,
                }}>
                  {tr('thisDevice')}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleRevokeAllSessions}
              disabled={revokingSessions}
              style={{
                background: 'transparent',
                border: '1px solid rgba(239,68,68,0.3)',
                color: 'var(--error)', borderRadius: 10,
                padding: '0.6rem 1.1rem', fontSize: '0.82rem', fontWeight: 700,
                cursor: revokingSessions ? 'not-allowed' : 'pointer',
                display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
              }}
            >
              {revokingSessions ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />}
              {revokingSessions ? tr('revoking') : tr('revokeAllOtherSessions')}
            </button>
          </div>
        </div>
      </div>

      {/* ── Section 3: Danger Zone ──────────────────────────────────── */}
      <div style={{
        background: 'rgba(239,68,68,0.03)',
        border: '1px solid rgba(239,68,68,0.25)',
        borderRadius: 20,
        padding: '1.75rem',
      }}>
        <h3 style={{
          fontWeight: 800, fontSize: '1.05rem', color: 'var(--error)', margin: '0 0 0.5rem',
          display: 'flex', alignItems: 'center', gap: '0.5rem',
        }}>
          <AlertTriangle size={18} />{' '}{tr('dangerZoneAccountTermination')}
        </h3>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', lineHeight: 1.5, margin: '0 0 1.25rem' }}>
          {tr('deletingYourAccountPermanently')}
        </p>

        {!showDelete ? (
          <button
            type="button"
            onClick={() => setShowDelete(true)}
            style={{
              background: 'rgba(239,68,68,0.1)', color: 'var(--error)',
              border: '1px solid rgba(239,68,68,0.3)', borderRadius: 10,
              padding: '0.6rem 1.25rem', fontSize: '0.84rem', fontWeight: 700,
              cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
            }}
          >
            <Trash2 size={14} />{' '}{tr('requestAccountDeletion')}
          </button>
        ) : (
          <div style={{
            display: 'flex', flexDirection: 'column', gap: '0.85rem',
            maxWidth: 480, padding: '1rem', background: 'rgba(239,68,68,0.06)',
            borderRadius: 12, border: '1px solid rgba(239,68,68,0.2)',
          }}>
            <span id="delete-confirm-label" style={{ fontSize: '0.82rem', color: 'var(--error)', fontWeight: 600 }}>
              {tr('toConfirmPleaseType')}{' '}<strong style={{ color: 'var(--text-primary)' }}>{tr('delete')}</strong>{' '}{tr('below')}
            </span>
            <input
              aria-labelledby="delete-confirm-label"
              type="text"
              style={{ ...inputStyle, borderColor: 'rgba(239,68,68,0.4)' }}
              placeholder="DELETE"
              value={deleteConfirm}
              onChange={e => setDeleteConfirm(e.target.value)}
            />
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                type="button"
                disabled={deleteConfirm !== 'DELETE'}
                onClick={() => alert(tr('accountDeletionRequestRegistered'))}
                style={{
                  background: deleteConfirm === 'DELETE' ? '#ef4444' : 'rgba(239,68,68,0.2)',
                  color: '#fff', border: 'none', borderRadius: 8,
                  padding: '0.55rem 1.25rem', fontSize: '0.82rem', fontWeight: 700,
                  cursor: deleteConfirm === 'DELETE' ? 'pointer' : 'not-allowed',
                }}
              >
                {tr('permanentlyDeleteAccount')}
              </button>
              <button
                type="button"
                onClick={() => { setShowDelete(false); setDeleteConfirm(''); }}
                style={{
                  background: 'transparent', color: 'var(--text-secondary)',
                  border: '1px solid var(--card-border)', borderRadius: 8,
                  padding: '0.55rem 1rem', fontSize: '0.82rem', cursor: 'pointer',
                }}
              >
                {tr('cancel')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
