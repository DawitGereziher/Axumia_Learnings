'use client';

// Staff page (phase H): feature flags and experiments with their results, and daily totals.

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { errMsg, panel, useAdmin } from '@/components/admin/shared';
import { authFetch } from '@/lib/auth';

interface Flag {
  key: string;
  description: string;
  enabled: boolean;
  rollout_pct: number;
  audience: string;
  variants: { key: string; weight: number }[] | null;
  primary_metric: string | null;
  started_at: string | null;
}
interface Results {
  enough_data: boolean;
  min_per_version: number;
  window_days: number;
  primary_metric: string | null;
  versions: { key: string; people: number; metrics: Record<string, { rate: number | null; x: number; p_value: number | null }> }[];
}
interface Series { metrics: string[]; days: { day: string; values: Record<string, number> }[] }

const METRICS = ['lesson_completed', 'course_enrolled', 'practice_answered', 'mock_exam_finished'];
const input: React.CSSProperties = { borderRadius: 8, border: '1px solid var(--card-border)', padding: '0.45rem 0.6rem', background: 'var(--bg-secondary)', color: 'var(--text-primary)', font: 'inherit' };
const cell: React.CSSProperties = { padding: '0.35rem 0.5rem', borderBottom: '1px solid var(--card-border)', textAlign: 'start', whiteSpace: 'nowrap' };
const small: React.CSSProperties = { fontSize: '0.8rem', padding: '0.35rem 0.8rem', borderRadius: 999 };
const empty = { key: '', description: '', enabled: false, rollout_pct: '0', audience: 'all', experiment: false, variants: 'control:50, b:50', primary_metric: 'lesson_completed' };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await authFetch(`/api/insights/admin${path}`, init);
  const body = (await r.json().catch(() => ({}))) as T & { message?: string | string[] };
  if (!r.ok) throw new Error(Array.isArray(body.message) ? body.message.join(' ') : body.message || 'Request failed');
  return body;
}

export default function AdminInsightsPage() {
  const t = useTranslations('adminInsights');
  const { showToast } = useAdmin();
  const [flags, setFlags] = useState<Flag[] | null>(null);
  const [series, setSeries] = useState<Series | null>(null);
  const [form, setForm] = useState(empty);
  const [results, setResults] = useState<{ key: string; data: Results } | null>(null);

  const load = useCallback(() => {
    call<Flag[]>('/flags').then(setFlags).catch((e) => showToast(errMsg(e), false));
    call<Series>('/metrics?days=30').then(setSeries).catch((e) => showToast(errMsg(e), false));
  }, [showToast]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const edit = (f: Flag) => setForm({
    key: f.key,
    description: f.description,
    enabled: f.enabled,
    rollout_pct: String(f.rollout_pct),
    audience: f.audience,
    experiment: !!f.variants,
    variants: f.variants ? f.variants.map((v) => `${v.key}:${v.weight}`).join(', ') : empty.variants,
    primary_metric: f.primary_metric ?? 'lesson_completed',
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const variants = form.experiment
      ? form.variants.split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
          const [key, weight] = p.split(':');
          return { key: key.trim(), weight: Number(weight) };
        })
      : null;
    try {
      await call(`/flags/${encodeURIComponent(form.key)}`, {
        method: 'PUT',
        body: JSON.stringify({
          description: form.description,
          enabled: form.enabled,
          rollout_pct: Number(form.rollout_pct),
          audience: form.audience,
          variants,
          primary_metric: form.experiment ? form.primary_metric : null,
        }),
      });
      showToast(t('saved'), true);
      setForm(empty);
      load();
    } catch (err) {
      showToast(errMsg(err), false);
    }
  };

  const open = (key: string) =>
    call<Results>(`/flags/${encodeURIComponent(key)}/results`).then((data) => setResults({ key, data })).catch((e) => showToast(errMsg(e), false));

  const recompute = () =>
    call('/metrics/recompute', { method: 'POST', body: JSON.stringify({ days: 30 }) })
      .then(() => { showToast(t('recomputed'), true); load(); })
      .catch((e) => showToast(errMsg(e), false));

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <section style={panel} aria-labelledby="ai-flags">
        <h2 id="ai-flags" style={{ margin: '0 0 0.25rem', fontSize: '1.05rem' }}>{t('flagsTitle')}</h2>
        <p style={{ margin: '0 0 0.75rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('flagsIntro')}</p>
        {!flags ? null : flags.length === 0 ? <p>{t('noFlags')}</p> : (
          <ul style={{ margin: '0 0 1rem', paddingInlineStart: '1.1rem', display: 'grid', gap: 6 }}>
            {flags.map((f) => (
              <li key={f.key}>
                <code>{f.key}</code> · {f.description} · {f.enabled ? t('on') : t('off')} · {t('rolloutLine', { pct: f.rollout_pct, audience: t(`audience.${f.audience}`) })}
                {f.variants && ` · ${t('experimentLine', { versions: f.variants.map((v) => v.key).join(', ') })}`}{' '}
                <button type="button" className="btn-ghost" style={small} onClick={() => edit(f)}>{t('edit')}</button>
                {f.variants && <button type="button" className="btn-ghost" style={small} onClick={() => open(f.key)}>{t('results')}</button>}
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={save} style={{ display: 'grid', gap: '0.5rem', maxWidth: 560 }}>
          <h3 style={{ margin: 0, fontSize: '0.95rem' }}>{t('editTitle')}</h3>
          <label style={{ display: 'grid', gap: 4 }}>{t('key')}<input required pattern="[a-z][a-z0-9_.\-]{1,59}" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} style={input} /></label>
          <label style={{ display: 'grid', gap: 4 }}>{t('description')}<input required minLength={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} style={input} /></label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />{t('enabled')}</label>
          <label style={{ display: 'grid', gap: 4 }}>{t('rollout')}<input type="number" min={0} max={100} value={form.rollout_pct} onChange={(e) => setForm({ ...form, rollout_pct: e.target.value })} style={input} /></label>
          <label style={{ display: 'grid', gap: 4 }}>{t('audienceLabel')}
            <select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })} style={input}>
              {['all', 'students', 'instructors', 'adults'].map((a) => <option key={a} value={a}>{t(`audience.${a}`)}</option>)}
            </select>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={form.experiment} onChange={(e) => setForm({ ...form, experiment: e.target.checked })} />{t('isExperiment')}</label>
          {form.experiment && (
            <>
              <label style={{ display: 'grid', gap: 4 }}>{t('versions')}<input value={form.variants} onChange={(e) => setForm({ ...form, variants: e.target.value })} style={input} /></label>
              <label style={{ display: 'grid', gap: 4 }}>{t('primaryMetric')}
                <select value={form.primary_metric} onChange={(e) => setForm({ ...form, primary_metric: e.target.value })} style={input}>
                  {METRICS.map((m) => <option key={m} value={m}>{t(`metric.${m}`)}</option>)}
                </select>
              </label>
              <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.82rem' }}>{t('experimentNote')}</p>
            </>
          )}
          <div><button type="submit" className="btn-primary" style={small}>{t('save')}</button></div>
        </form>
      </section>

      {results && (
        <section style={panel} aria-labelledby="ai-results">
          <h2 id="ai-results" style={{ margin: '0 0 0.25rem', fontSize: '1.05rem' }}>{t('resultsTitle', { key: results.key })}</h2>
          <p style={{ margin: '0 0 0.5rem', color: results.data.enough_data ? 'var(--text-muted)' : 'var(--warning)', fontSize: '0.85rem' }}>
            {results.data.enough_data ? t('resultsNote', { days: results.data.window_days }) : t('notEnough', { n: results.data.min_per_version })}
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: '0.88rem' }}>
              <thead>
                <tr><th style={cell}>{t('version')}</th><th style={cell}>{t('people')}</th>
                  {METRICS.map((m) => <th key={m} style={cell}>{t(`metric.${m}`)}{m === results.data.primary_metric ? ' *' : ''}</th>)}
                </tr>
              </thead>
              <tbody>
                {results.data.versions.map((v) => (
                  <tr key={v.key}>
                    <td style={cell}>{v.key}</td>
                    <td style={cell}>{v.people}</td>
                    {METRICS.map((m) => (
                      <td key={m} style={cell}>
                        {v.metrics[m].rate === null ? '—' : `${v.metrics[m].rate}%`}
                        {v.metrics[m].p_value !== null && <span style={{ color: 'var(--text-muted)' }}> (p {v.metrics[m].p_value})</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section style={panel} aria-labelledby="ai-metrics">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <h2 id="ai-metrics" style={{ margin: 0, fontSize: '1.05rem' }}>{t('metricsTitle')}</h2>
          <button type="button" className="btn-ghost" style={small} onClick={recompute}>{t('recompute')}</button>
        </div>
        <p style={{ margin: '0.25rem 0 0.75rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('metricsIntro')}</p>
        {!series ? null : series.days.length === 0 ? <p>{t('noMetrics')}</p> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: '0.85rem' }}>
              <thead><tr><th style={cell}>{t('day')}</th>{series.metrics.map((m) => <th key={m} style={cell}>{t(`daily.${m}`)}</th>)}</tr></thead>
              <tbody>
                {[...series.days].reverse().map((d) => (
                  <tr key={d.day}><td style={cell}>{d.day}</td>{series.metrics.map((m) => <td key={m} style={cell}>{d.values[m] ?? '—'}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
