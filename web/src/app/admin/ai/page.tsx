'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { errMsg, useAdmin } from '@/components/admin/shared';
import { API, authFetch } from '@/lib/auth';

interface UsageDay { day: string; purpose: string; people: number; requests: number; input_tokens: number; output_tokens: number }
interface Usage {
  provider: string;
  live: boolean;
  held_back: null | 'not_configured' | 'transfer_not_approved';
  limits: { messagesPerLearner: number; tokensPerLearner: number; dailyTokenBudget: number; copilotPerInstructor: number };
  budget_left_today: number;
  days: UsageDay[];
  ratings: { helpful: number; not_helpful: number };
}
interface Report {
  id: string;
  content: string;
  report_reason: string | null;
  reported_at: string;
  conversation: { id: string; title: string };
}

async function call(path: string, method = 'GET') {
  const res = await authFetch(`${API}/api${path}`, { method });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message : `HTTP ${res.status}`);
  return data;
}

const cell: React.CSSProperties = { padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--card-border)', textAlign: 'start' };

/** AI tutor use, cost limits and reported answers (phase B, docs/AI_TUTOR.md). */
export default function AdminAiPage() {
  const tr = useTranslations('pages.admin');
  const { showToast } = useAdmin();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [reports, setReports] = useState<Report[]>([]);

  const load = useCallback(async () => {
    try {
      const [u, r] = await Promise.all([call('/tutor/admin/usage?days=30'), call('/tutor/admin/reports')]);
      setUsage(u);
      setReports(r);
    } catch (e) { showToast(errMsg(e), false); }
  }, [showToast]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { void load(); }, [load]);

  const resolve = async (id: string) => {
    try {
      await call(`/tutor/admin/reports/${id}/resolve`, 'PATCH');
      setReports((list) => list.filter((r) => r.id !== id));
      showToast(tr('aiReportResolved'));
    } catch (e) { showToast(errMsg(e), false); }
  };

  const totals = (usage?.days ?? []).reduce(
    (a, d) => ({ requests: a.requests + d.requests, tokens: a.tokens + d.input_tokens + d.output_tokens }),
    { requests: 0, tokens: 0 },
  );

  return (
    <div>
      <h1 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0 0 0.25rem' }}>{tr('aiTitle')}</h1>
      <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem' }}>{tr('aiIntro')}</p>
      {usage && (
        <>
          <p style={{ margin: '0 0 0.5rem' }}>
            <strong>{usage.live ? tr('aiLive', { provider: usage.provider }) : tr('aiMock')}</strong>
            {usage.held_back && <> {tr(`aiHeldBack.${usage.held_back}`)}</>}
          </p>
          <p style={{ margin: '0 0 1rem', color: 'var(--text-secondary)' }}>
            {tr('aiLimits', {
              messages: usage.limits.messagesPerLearner,
              copilot: usage.limits.copilotPerInstructor,
              budget: usage.limits.dailyTokenBudget.toLocaleString(),
              left: Math.max(0, usage.budget_left_today).toLocaleString(),
            })}
          </p>
          <p style={{ margin: '0 0 1rem' }}>
            {tr('aiTotals', { requests: totals.requests, tokens: totals.tokens.toLocaleString(), helpful: usage.ratings.helpful, notHelpful: usage.ratings.not_helpful })}
          </p>
          <div style={{ overflowX: 'auto', background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, marginBottom: '1.5rem' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
              <caption className="sr-only">{tr('aiTableCaption')}</caption>
              <thead>
                <tr>
                  <th scope="col" style={cell}>{tr('aiDay')}</th>
                  <th scope="col" style={cell}>{tr('aiPurpose')}</th>
                  <th scope="col" style={cell}>{tr('aiPeople')}</th>
                  <th scope="col" style={cell}>{tr('aiRequests')}</th>
                  <th scope="col" style={cell}>{tr('aiTokens')}</th>
                </tr>
              </thead>
              <tbody>
                {usage.days.length === 0 && (
                  <tr><td style={cell} colSpan={5}>{tr('aiNoUse')}</td></tr>
                )}
                {[...usage.days].reverse().map((d) => (
                  <tr key={`${d.day}-${d.purpose}`}>
                    <td style={cell}>{d.day}</td>
                    <td style={cell}>{tr(`aiPurposes.${['tutor', 'copilot', 'grading'].includes(d.purpose) ? d.purpose : 'tutor'}`)}</td>
                    <td style={cell}>{d.people}</td>
                    <td style={cell}>{d.requests}</td>
                    <td style={cell}>{(d.input_tokens + d.output_tokens).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <h2 style={{ fontSize: '1.1rem', margin: '0 0 0.5rem' }}>{tr('aiReportsTitle')}</h2>
      {reports.length === 0 ? (
        <p style={{ color: 'var(--text-secondary)' }}>{tr('aiNoReports')}</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '0.75rem' }}>
          {reports.map((r) => (
            <li key={r.id} style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '1rem' }}>
              <p style={{ margin: '0 0 0.25rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{r.conversation.title}</p>
              <p style={{ margin: '0 0 0.5rem', whiteSpace: 'pre-wrap' }}>{r.content}</p>
              <p style={{ margin: '0 0 0.5rem' }}><strong>{tr('aiReason')}</strong> {r.report_reason}</p>
              <button type="button" className="btn-ghost" onClick={() => resolve(r.id)}>{tr('aiResolve')}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
