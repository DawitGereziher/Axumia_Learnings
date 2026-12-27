'use client';

import React, { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Cpu } from 'lucide-react';
import { api, errMsg, useAdmin, type PlatformStats } from '@/components/admin/shared';

type QueueCounts = Record<string, { completed: number; active: number; waiting: number; failed: number }>;

/** Admin overview: platform totals, and background queues for full admins. */
export default function AdminOverviewPage() {
  const tr = useTranslations('pages.admin');
  const format = useFormatter();
  const { showToast, scopes } = useAdmin();
  // Revenue is for full and finance admins
  const showMoney = scopes.length === 0 || scopes.includes('finance');
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [queues, setQueues] = useState<QueueCounts | null>(null);

  useEffect(() => {
    api.get('/stats').then(setStats).catch((e) => showToast(errMsg(e), false));
    if (scopes.length === 0) {
      api.get('/queues/status').then((q) => setQueues(q.queues || null)).catch(() => setQueues(null));
    }
  }, [showToast, scopes]);

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '2.5rem' }}>
        <div style={{ background: 'rgba(15,23,42,0.7)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 16, padding: '1.5rem' }}>
          <div style={{ fontSize: '0.8rem', color: '#94a3b8', fontWeight: 600 }}>{tr('totalUsers')}</div>
          <div style={{ fontSize: '2rem', fontWeight: 800, color: '#f8fafc', margin: '0.4rem 0' }}>{stats?.users.total ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{tr('studentsInstructors', { usersStudents: stats?.users.students ?? 0, usersInstructors: stats?.users.instructors ?? 0 })}</div>
        </div>

        {showMoney && (
          <div style={{ background: 'rgba(15,23,42,0.7)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 16, padding: '1.5rem' }}>
            <div style={{ fontSize: '0.8rem', color: '#34d399', fontWeight: 600 }}>{tr('totalGrossRevenue')}</div>
            <div style={{ fontSize: '2rem', fontWeight: 800, color: '#34d399', margin: '0.4rem 0' }}>
              {format.number(Number(stats?.finance.totalRevenue ?? 0))} <span style={{ fontSize: '1rem' }}>{tr('etb')}</span>
            </div>
            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{tr('n15CommissionPlatformModel')}</div>
          </div>
        )}

        <div style={{ background: 'rgba(15,23,42,0.7)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 16, padding: '1.5rem' }}>
          <div style={{ fontSize: '0.8rem', color: '#f59e0b', fontWeight: 600 }}>{tr('pendingKycApplications')}</div>
          <div style={{ fontSize: '2rem', fontWeight: 800, color: '#f59e0b', margin: '0.4rem 0' }}>{stats?.finance.pendingKycApprovals ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{tr('awaitingVerificationActivation')}</div>
        </div>

        <div style={{ background: 'rgba(15,23,42,0.7)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 16, padding: '1.5rem' }}>
          <div style={{ fontSize: '0.8rem', color: '#818cf8', fontWeight: 600 }}>{tr('publishedCourses')}</div>
          <div style={{ fontSize: '2rem', fontWeight: 800, color: '#818cf8', margin: '0.4rem 0' }}>{stats?.content.publishedCourses ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{tr('liveOnPublicCatalog')}</div>
        </div>
      </div>

      {/* BullMQ Queues */}
      {queues && (
        <div style={{ background: 'rgba(15,23,42,0.7)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 16, padding: '1.5rem' }}>
          <h3 style={{ fontWeight: 800, fontSize: '1.1rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Cpu size={18} color="#818cf8" />{' '}{tr('bullmqAsynchronousQueuesStatus')}
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
            {Object.entries(queues).map(([name, count]) => (
              <div key={name} style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 12, padding: '1rem', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#f8fafc', marginBottom: '0.5rem', textTransform: 'capitalize' }}>
                  {tr('queue', { name: name ?? '' })}
                </div>
                <div style={{ fontSize: '0.78rem', color: '#94a3b8', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div>{tr('completed')}{' '}<strong style={{ color: '#34d399' }}>{count.completed}</strong></div>
                  <div>{tr('activeWaiting')}{' '}<strong style={{ color: '#818cf8' }}>{count.active + count.waiting}</strong></div>
                  <div>{tr('failed')}{' '}<strong style={{ color: '#ef4444' }}>{count.failed}</strong></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
