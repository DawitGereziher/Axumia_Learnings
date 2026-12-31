'use client';

// Shared pieces of the admin console (checklist part 9): types, the admin API client, the note
// dialog and the context each admin page uses for toasts and the navigation badges.
import React, { createContext, useContext, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { authFetch } from '@/lib/auth';
import { useModal } from '@/lib/useModal';
import { responseError } from '@/lib/http';

export const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export interface PlatformStats {
  users: { total: number; students: number; instructors: number };
  content: { publishedCourses: number };
  finance: { totalRevenue: string | number; pendingPayouts: number; pendingKycApprovals: number };
}

export interface KycProfile {
  id: string;
  user_id: string;
  kyc_status: string;
  bio: string | null;
  headline: string | null;
  hourly_rate: string;
  fayda_fan_number?: string | null;
  tin_number?: string | null;
  kyc_submitted_at?: string | null;
  kyc_reviewed_at?: string | null;
  kyc_reviewed_by?: string | null;
  kyc_rejection_reason?: string | null;
  kyc_data?: {
    legal_name?: string;
    phone?: string;
    date_of_birth?: string;
    gender?: string;
    region?: string;
    residential_address?: string;
    country?: string;
    id_type?: string;
    id_number?: string;
    id_expiry?: string;
    education_level?: string;
    institution?: string;
    notes?: string;
    fayda_fan_number?: string;
    tin_number?: string;
  };
  signedKycDocs?: Array<{ key: string; url: string | null }>;
  docPreviews?: {
    id_front?: { key: string; url: string | null; label: string };
    id_back?: { key: string; url: string | null; label: string };
    selfie?: { key: string; url: string | null; label: string };
    certificate?: { key: string; url: string | null; label: string };
  };
  created_at: string;
  updated_at: string;
  user: { email: string; first_name: string | null; last_name: string | null };
  /** Masked numbers from the list; the full application is fetched on demand (audited) */
  kyc?: {
    fayda_masked: string | null;
    tin_masked: string | null;
    doc_count: number;
    shared_with_profiles: string[];
  } | null;
}

export interface KycApplicationView {
  application: (NonNullable<KycProfile['kyc_data']> & { other_docs?: string[] }) | null;
  previews: { id_front?: string | null; id_back?: string | null; selfie?: string | null; certificate?: string | null };
  documents: Array<{ key: string; url: string | null }>;
}

export interface Payout {
  id: string;
  instructor_id: string;
  amount: string;
  currency: string;
  status: string;
  method: string;
  account_details?: string | null;
  destination_masked?: string | null;
  notes?: string | null;
  paid_at: string | null;
  created_at: string;
  transaction?: { amount: string; currency: string; created_at: string };
}

export interface UserRow {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  role: string;
  is_email_verified: boolean;
  status?: string;
  /** Console areas of an admin; empty means every area */
  admin_areas?: string[];
  created_at: string;
  instructorProfile: { kyc_status: string; is_active: boolean } | null;
}

export interface CourseRow {
  id: string;
  title: string;
  slug: string;
  status: string;
  price: string | number;
  created_at: string;
  instructor: { user: { first_name: string; last_name: string; email: string } };
  category: { name: string } | null;
  _count: { purchases: number; lessons: number };
}

export interface TransactionRow {
  id: string;
  provider_tx_ref: string | null;
  amount: string | number;
  platform_fee: string | number;
  currency: string;
  status: string;
  created_at: string;
  user: { email: string; first_name: string; last_name: string } | null;
}

export interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  icon: string | null;
  _count?: { courses: number };
}

export type Tab = 'stats' | 'kyc' | 'payouts' | 'users' | 'courses' | 'transactions' | 'categories' | 'refunds' | 'reports' | 'bookings' | 'disputes';
export type PayoutDecision = 'processing' | 'paid' | 'failed' | 'rejected';

/** Which decisions the finance service accepts from each payout status. */
export const PAYOUT_NEXT: Record<string, PayoutDecision[]> = {
  pending: ['processing', 'paid', 'rejected', 'failed'],
  processing: ['paid', 'failed'],
};

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export async function apiError(r: Response): Promise<Error> {
  const body = await r.clone().json().catch(() => ({}));
  return new Error(await responseError(r, body?.code || `HTTP ${r.status}`));
}

export const api = {
  get: (path: string) =>
    authFetch(`${API}/api/admin${path}`).then(async (r) => {
      if (!r.ok) throw await apiError(r);
      return r.json();
    }),
  post: (path: string, body?: object) =>
    authFetch(`${API}/api/admin${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => {
      if (!r.ok) throw await apiError(r);
      return r.json();
    }),
  patch: (path: string, body: object) =>
    authFetch(`${API}/api/admin${path}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(async (r) => {
      if (!r.ok) throw await apiError(r);
      return r.json();
    }),
};

export function NoteDialog({
  title, actionLabel, actionColor, placeholder, onConfirm, onCancel, busy,
}: {
  title: string; actionLabel: string; actionColor: string; placeholder?: string;
  onConfirm: (note: string) => void; onCancel: () => void; busy: boolean;
}) {
  const modalRef = useModal(true, () => { onCancel(); });
  const t = useTranslations('pages.admin');
  const [note, setNote] = useState('');
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 500,
      background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem',
    }}>
      <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="app-admin-modal-1-title" style={{
        background: 'var(--card-bg)', border: '1px solid var(--card-border)',
        borderRadius: 20, padding: '2rem', width: '100%', maxWidth: 440,
        boxShadow: '0 30px 80px rgba(0,0,0,0.6)',
      }}>
        <h3 id="app-admin-modal-1-title" style={{ fontWeight: 800, fontSize: '1.1rem', marginBottom: '1rem', color: 'var(--text-primary)' }}>{title}</h3>
        <textarea aria-label={placeholder || t('internalNoteOptional')}
          placeholder={placeholder || t('internalNoteOptional')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          style={{
            width: '100%', padding: '0.85rem 1rem',
            background: 'var(--overlay-1)',
            border: '1px solid var(--card-border)',
            borderRadius: 10, color: 'var(--text-primary)', fontSize: '0.9rem',
            resize: 'vertical', outline: 'none', marginBottom: '1.25rem',
          }}
        />
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
          <button
            onClick={onCancel}
            style={{
              padding: '0.65rem 1.25rem', borderRadius: 10,
              background: 'var(--overlay-1)', border: '1px solid var(--card-border)',
              color: 'var(--text-secondary)', cursor: 'pointer', fontWeight: 600, fontSize: '0.88rem',
            }}
          >{t('cancel')}</button>
          <button
            onClick={() => onConfirm(note)}
            disabled={busy}
            style={{
              padding: '0.65rem 1.25rem', borderRadius: 10,
              background: actionColor, border: 'none',
              color: '#fff', cursor: busy ? 'not-allowed' : 'pointer',
              fontWeight: 700, fontSize: '0.88rem', opacity: busy ? 0.7 : 1,
              display: 'flex', alignItems: 'center', gap: '0.4rem',
            }}
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : null}
            {actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface AdminContextValue {
  showToast: (msg: string, ok?: boolean) => void;
  /** Reloads the counts on the navigation (pending KYC, pending payouts) */
  refreshCounts: () => void;
  /** The signed-in admin's areas; empty means every area */
  scopes: string[];
}

export const AdminContext = createContext<AdminContextValue>({
  showToast: () => undefined,
  refreshCounts: () => undefined,
  scopes: [],
});

export function useAdmin() {
  return useContext(AdminContext);
}

/** Shared card style of the console's dark panels. */
export const panel: React.CSSProperties = {
  background: 'var(--card-bg)',
  border: '1px solid var(--card-border)',
  borderRadius: 16,
};


/** Console areas (the server enforces the same in backend/src/admin/admin-areas.ts). */
export const ADMIN_AREAS = ['support', 'kyc', 'finance', 'content'] as const;
export type AdminRouteArea = 'any' | 'full' | (typeof ADMIN_AREAS)[number];

/** Whether an admin with these areas (empty: all) may use a page of this area. */
export function mayUse(areas: readonly string[], area: AdminRouteArea): boolean {
  if (areas.length === 0 || area === 'any') return true;
  if (area === 'full') return false;
  return areas.includes(area);
}

/** Rows per page on the console's lists (the API allows up to 100). */
export const PAGE_SIZE = 50;

/** Previous / next for a paged list, with "page 2 of 7". */
export function Pager({ page, total, pageSize, onPage }: {
  page: number; total: number; pageSize: number; onPage: (page: number) => void;
}) {
  const t = useTranslations('pages.admin');
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  if (total <= pageSize) return null;
  const button: React.CSSProperties = {
    padding: '0.45rem 0.9rem', borderRadius: 8, background: 'var(--overlay-1)',
    border: '1px solid var(--card-border)', color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.82rem',
  };
  return (
    <nav aria-label={t('pagination')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1rem' }}>
      <button type="button" style={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>{t('previousPage')}</button>
      <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }} aria-live="polite">{t('pageOf', { page, pages, total })}</span>
      <button type="button" style={button} disabled={page >= pages} onClick={() => onPage(page + 1)}>{t('nextPage')}</button>
    </nav>
  );
}

/** Chooses which console areas another admin may use. No ticks means every area. */
export function AdminAreasDialog({ user, busy, onSave, onCancel }: {
  user: UserRow; busy: boolean; onSave: (areas: string[]) => void; onCancel: () => void;
}) {
  const t = useTranslations('pages.admin');
  const modalRef = useModal(true, onCancel);
  const [areas, setAreas] = useState<string[]>(user.admin_areas ?? []);
  const toggle = (a: string, on: boolean) =>
    setAreas((prev) => (on ? [...new Set([...prev, a])] : prev.filter((x) => x !== a)));
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 500, background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
      <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="admin-areas-title" style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 20, padding: '2rem', width: '100%', maxWidth: 460 }}>
        <h3 id="admin-areas-title" style={{ fontWeight: 800, fontSize: '1.1rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
          {t('areasTitle', { email: user.email })}
        </h3>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>{t('areasIntro')}</p>
        <fieldset style={{ border: 0, padding: 0, margin: '0 0 1.25rem' }}>
          <legend className="sr-only">{t('areasTitle', { email: user.email })}</legend>
          {ADMIN_AREAS.map((a) => (
            <label key={a} style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', padding: '0.45rem 0', color: 'var(--text-primary)', cursor: 'pointer' }}>
              <input type="checkbox" checked={areas.includes(a)} onChange={(e) => toggle(a, e.target.checked)} style={{ width: 18, height: 18, marginTop: 2 }} />
              <span>
                <strong>{t(`area.${a}`)}</strong>
                <span style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{t(`areaHint.${a}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p style={{ color: 'var(--gold)', fontSize: '0.8rem', marginBottom: '1.25rem' }}>
          {areas.length === 0 ? t('areasAllNote') : t('areasLimitedNote')}
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
          <button type="button" onClick={onCancel} style={{ padding: '0.65rem 1.25rem', borderRadius: 10, background: 'var(--overlay-1)', border: '1px solid var(--card-border)', color: 'var(--text-secondary)', fontWeight: 600 }}>{t('cancel')}</button>
          <button type="button" disabled={busy} onClick={() => onSave(areas)} style={{ padding: '0.65rem 1.25rem', borderRadius: 10, background: '#d4af37', border: 'none', color: '#111', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
            {t('saveAreas')}
          </button>
        </div>
      </div>
    </div>
  );
}
