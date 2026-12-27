'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations, useFormatter } from 'next-intl';
import { Download } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';
import { downloadText } from '@/lib/http';
import { API, api, apiError, errMsg, useAdmin, Pager, PAGE_SIZE, AdminAreasDialog, type UserRow } from '@/components/admin/shared';

/** Accounts: search, suspend or reactivate, confirm an email address; full admins also change roles and admin areas. */
export default function AdminUsersPage() {
  const tr = useTranslations('pages.admin');
  const format = useFormatter();
  const { showToast, scopes } = useAdmin();
  const { user } = useAuth();
  const full = scopes.length === 0;
  const [users, setUsers] = useState<UserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [userRoleBusy, setUserRoleBusy] = useState<string | null>(null);
  const [areasFor, setAreasFor] = useState<UserRow | null>(null);

  const loadUsers = useCallback(async () => {
    const qs = new URLSearchParams({ limit: String(PAGE_SIZE), page: String(page) });
    if (userRoleFilter) qs.set('role', userRoleFilter);
    if (userSearch) qs.set('search', userSearch);
    try {
      const d = await api.get(`/users?${qs}`);
      setUsers(d.data || []);
      setTotal(Number(d.total ?? 0));
    } catch (e) { showToast(errMsg(e), false); }
  }, [userSearch, userRoleFilter, page, showToast]);

  useEffect(() => {
    const t = setTimeout(() => { void loadUsers(); }, 300);
    return () => clearTimeout(t);
  }, [loadUsers]);

  const changeUserRole = async (u: UserRow, role: string) => {
    if (role === u.role) return;
    if (!confirm(tr('changeRoleConfirm', { email: u.email, role: tr(role) }))) return;
    setUserRoleBusy(u.id);
    try {
      await api.patch(`/users/${u.id}/role`, { role });
      showToast(tr('roleChanged'));
      loadUsers();
    } catch (e) { showToast(errMsg(e), false); }
    finally { setUserRoleBusy(null); }
  };

  const setUserStatus = async (u: UserRow, status: 'active' | 'suspended') => {
    let reason: string | null | undefined;
    if (status === 'suspended') {
      reason = prompt(tr('suspendReasonPrompt', { email: u.email }));
      if (reason === null) return;
    } else if (!confirm(tr('reactivateConfirm', { email: u.email }))) {
      return;
    }
    setUserRoleBusy(u.id);
    try {
      await api.patch(`/users/${u.id}/status`, { status, ...(reason && reason.trim() ? { reason: reason.trim().slice(0, 500) } : {}) });
      showToast(status === 'suspended' ? tr('userSuspended') : tr('userReactivated'));
      loadUsers();
    } catch (e) { showToast(errMsg(e), false); }
    finally { setUserRoleBusy(null); }
  };

  const verifyUserEmail = async (u: UserRow) => {
    if (!confirm(tr('verifyEmailConfirm', { email: u.email }))) return;
    setUserRoleBusy(u.id);
    try {
      await api.patch(`/users/${u.id}/verify-email`, { is_email_verified: true });
      showToast(tr('emailMarkedVerified'));
      loadUsers();
    } catch (e) { showToast(errMsg(e), false); }
    finally { setUserRoleBusy(null); }
  };

  const saveAreas = async (u: UserRow, areas: string[]) => {
    setUserRoleBusy(u.id);
    try {
      await api.patch(`/users/${u.id}/admin-areas`, { areas });
      showToast(tr('areasSaved'));
      setAreasFor(null);
      loadUsers();
    } catch (e) { showToast(errMsg(e), false); }
    finally { setUserRoleBusy(null); }
  };

  const handleExportNewsletter = async () => {
    try {
      const r = await authFetch(`${API}/api/admin/newsletter/export`);
      if (!r.ok) throw await apiError(r);
      const csv = await r.text();
      downloadText(csv, `axumia_newsletter_${new Date().toISOString().slice(0, 10)}.csv`);
      showToast(tr('exportedNewsletter'));
    } catch (e) { showToast(errMsg(e), false); }
  };

  if (!user) return null;

  return (
    <>
      <div>
        <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
          <input aria-label={tr('searchByNameOr')}
            type="search"
            placeholder={tr('searchByNameOr')}
            value={userSearch}
            onChange={(e) => { setUserSearch(e.target.value); setPage(1); }}
            style={{ flex: 1, minWidth: 240, padding: '0.75rem 1rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 10, color: 'var(--text-primary)', outline: 'none' }}
          />
          <select
            aria-label={tr('filterByRole')}
            value={userRoleFilter}
            onChange={(e) => { setUserRoleFilter(e.target.value); setPage(1); }}
            style={{ padding: '0.75rem 1rem', background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 10, color: 'var(--text-primary)', outline: 'none' }}
          >
            <option value="">{tr('allRoles')}</option>
            <option value="student">{tr('student')}</option>
            <option value="instructor">{tr('instructor')}</option>
            <option value="admin">{tr('admin')}</option>
          </select>
          {full && (
          <button
            type="button"
            onClick={handleExportNewsletter}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem 1.25rem', borderRadius: 10, background: '#818cf8', border: 'none', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
          >
            <Download size={16} aria-hidden="true" />{' '}{tr('exportNewsletter')}
          </button>
          )}
        </div>

        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, overflow: 'hidden' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1.2fr 140px 120px 260px', padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--card-border)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            <span>{tr('user')}</span>
            <span>{tr('email')}</span>
            <span>{tr('role')}</span>
            <span>{tr('joined')}</span>
            <span>{tr('actions')}</span>
          </div>
          {users.map((u) => {
            const suspended = u.status === 'suspended';
            const busy = userRoleBusy === u.id;
            const isSelf = u.id === user.id;
            return (
            <div key={u.id} style={{ display: 'grid', gridTemplateColumns: '1.3fr 1.2fr 140px 120px 260px', padding: '0.9rem 1.25rem', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.04)', opacity: suspended ? 0.7 : 1 }}>
              <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                {u.first_name} {u.last_name || ''}
                {suspended && (
                  <span style={{ marginInlineStart: '0.5rem', fontSize: '0.65rem', fontWeight: 800, color: 'var(--error)', textTransform: 'uppercase' }}>{tr('suspendedBadge')}</span>
                )}
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {u.email}
                {!u.is_email_verified && (
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--warning)' }}>{tr('emailNotVerified')}</span>
                )}
              </div>
              <select
                aria-label={tr('changeRoleFor', { email: u.email })}
                value={u.role}
                disabled={busy || isSelf || !full}
                onChange={(e) => changeUserRole(u, e.target.value)}
                style={{ padding: '0.35rem 0.5rem', background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 8, color: u.role === 'admin' ? '#d4af37' : u.role === 'instructor' ? '#818cf8' : '#34d399', fontSize: '0.78rem', fontWeight: 700 }}
              >
                <option value="student">{tr('student')}</option>
                <option value="instructor">{tr('instructor')}</option>
                <option value="admin">{tr('admin')}</option>
              </select>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {format.dateTime(new Date(u.created_at), { dateStyle: 'medium' })}
                {u.role === 'admin' && (
                  <span style={{ display: 'block', color: 'var(--gold)', marginTop: 2 }}>
                    {(u.admin_areas ?? []).length === 0
                      ? tr('allAreas')
                      : (u.admin_areas ?? []).map((a) => tr(`area.${a}`)).join(', ')}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {!isSelf && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setUserStatus(u, suspended ? 'active' : 'suspended')}
                    style={{ padding: '0.3rem 0.6rem', borderRadius: 6, fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer', ...(suspended
                      ? { background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.4)', color: 'var(--success)' }
                      : { background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.4)', color: 'var(--error)' }) }}
                  >
                    {suspended ? tr('reactivate') : tr('suspend')}
                  </button>
                )}
                {full && !isSelf && u.role === 'admin' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setAreasFor(u)}
                    style={{ padding: '0.3rem 0.6rem', borderRadius: 6, background: 'rgba(212,175,55,0.12)', border: '1px solid rgba(212,175,55,0.4)', color: 'var(--gold)', fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer' }}
                  >
                    {tr('editAreas')}
                  </button>
                )}
                {!u.is_email_verified && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => verifyUserEmail(u)}
                    style={{ padding: '0.3rem 0.6rem', borderRadius: 6, background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.4)', color: 'var(--warning)', fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer' }}
                  >
                    {tr('markEmailVerified')}
                  </button>
                )}
              </div>
            </div>
            );
          })}
        </div>
      </div>
      <Pager page={page} total={total} pageSize={PAGE_SIZE} onPage={setPage} />
      {areasFor && (
        <AdminAreasDialog
          user={areasFor}
          busy={userRoleBusy === areasFor.id}
          onCancel={() => setAreasFor(null)}
          onSave={(areas) => saveAreas(areasFor, areas)}
        />
      )}
    </>
  );
}
