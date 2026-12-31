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
        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.5rem' }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>{tr('totalUsers')}</div>
          <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0.4rem 0' }}>{stats?.users.total ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{tr('studentsInstructors', { usersStudents: stats?.users.students ?? 0, usersInstructors: stats?.users.instructors ?? 0 })}</div>
        </div>

        {showMoney && (
          <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.5rem' }}>
            <div style={{ fontSize: '0.8rem', color: 'var(--success)', fontWeight: 600 }}>{tr('totalGrossRevenue')}</div>
            <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--success)', margin: '0.4rem 0' }}>
              {format.number(Number(stats?.finance.totalRevenue ?? 0))} <span style={{ fontSize: '1rem' }}>{tr('etb')}</span>
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{tr('n15CommissionPlatformModel')}</div>
          </div>
        )}

        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.5rem' }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--warning)', fontWeight: 600 }}>{tr('pendingKycApplications')}</div>
          <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--warning)', margin: '0.4rem 0' }}>{stats?.finance.pendingKycApprovals ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{tr('awaitingVerificationActivation')}</div>
        </div>

        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.5rem' }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--info)', fontWeight: 600 }}>{tr('publishedCourses')}</div>
          <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--info)', margin: '0.4rem 0' }}>{stats?.content.publishedCourses ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{tr('liveOnPublicCatalog')}</div>
        </div>
      </div>

      {/* BullMQ Queues */}
      {queues && (
        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '1.5rem' }}>
          <h3 style={{ fontWeight: 800, fontSize: '1.1rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Cpu size={18} color="var(--info)" />{' '}{tr('bullmqAsynchronousQueuesStatus')}
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
            {Object.entries(queues).map(([name, count]) => (
              <div key={name} style={{ background: 'var(--overlay-1)', borderRadius: 12, padding: '1rem', border: '1px solid var(--card-border)' }}>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)', marginBottom: '0.5rem', textTransform: 'capitalize' }}>
                  {tr('queue', { name: name ?? '' })}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div>{tr('completed')}{' '}<strong style={{ color: 'var(--success)' }}>{count.completed}</strong></div>
                  <div>{tr('activeWaiting')}{' '}<strong style={{ color: 'var(--info)' }}>{count.active + count.waiting}</strong></div>
                  <div>{tr('failed')}{' '}<strong style={{ color: 'var(--error)' }}>{count.failed}</strong></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
