'use client';

import React, { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { responseError } from '@/lib/http';
import { EditorCourse } from './types';
import { hint, label, panel, panelTitle } from './styles';

interface Props {
  course: EditorCourse;
  onSaved: (message: string) => void;
}

/** Free or a price in ETB. A new price applies to new buyers only. */
export default function PricingPanel({ course, onSaved }: Props) {
  const t = useTranslations('courseEditor.pricing');
  const format = useFormatter();
  const initial = Number(course.price) || 0;
  const [paid, setPaid] = useState(initial > 0);
  const [price, setPrice] = useState(initial > 0 ? String(initial) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const amount = paid ? Number(price.trim()) : 0;
    if (paid && (!/^\d+(\.\d{1,2})?$/.test(price.trim()) || amount <= 0 || amount > 1_000_000)) {
      setError(t('priceInvalid'));
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch(`/api/courses/${course.id}`, { method: 'PATCH', body: JSON.stringify({ price: amount }) });
      if (!res.ok) { setError(await responseError(res, t('saveFailed'))); return; }
      onSaved(t('saved'));
    } catch {
      setError(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const buyers = Number(course._count?.purchases ?? 0);

  return (
    <form onSubmit={save} style={panel} aria-labelledby="pricing-heading" noValidate>
      <h2 id="pricing-heading" style={panelTitle}>{t('heading')}</h2>
      {error && <p role="alert" style={{ color: '#b91c1c', fontWeight: 600, margin: 0 }}>{error}</p>}
      <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
        <legend style={{ ...label, marginBottom: '0.5rem' }}>{t('question')}</legend>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text-primary)' }}>
          <input type="radio" name="pricing" checked={!paid} onChange={() => setPaid(false)} /> {t('free')}
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text-primary)' }}>
          <input type="radio" name="pricing" checked={paid} onChange={() => setPaid(true)} /> {t('paid')}
        </label>
      </fieldset>
      {paid && (
        <div style={{ maxWidth: 260 }}>
          <label htmlFor="p-price" style={label}>{t('priceLabel')}</label>
          <input id="p-price" type="number" min={1} max={1000000} step="0.01" inputMode="decimal" className="input-field" style={{ width: '100%' }}
            value={price} onChange={(e) => setPrice(e.target.value)} aria-describedby="p-price-hint" />
          <p id="p-price-hint" style={hint}>
            {Number(price) > 0 ? t('shownAs', { price: format.number(Number(price), 'etb') }) : t('priceHint')}
          </p>
        </div>
      )}
      {buyers > 0 && <p style={hint}>{t('buyersKeep', { count: buyers })}</p>}
      <div>
        <button type="submit" className="btn-primary" disabled={saving} aria-busy={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {saving ? t('saving') : t('save')}
        </button>
      </div>
    </form>
  );
}
