'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { api, errMsg, useAdmin, type CategoryRow } from '@/components/admin/shared';

/** Course categories: add and remove. */
export default function AdminCategoriesPage() {
  const tr = useTranslations('pages.admin');
  const { showToast } = useAdmin();
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('');
  const [catSubmitting, setCatSubmitting] = useState(false);

  const loadCategories = useCallback(async () => {
    try { setCategories(await api.get('/categories')); } catch (e) { showToast(errMsg(e), false); }
  }, [showToast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads this page's data from the API
  useEffect(() => { void loadCategories(); }, [loadCategories]);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setCatSubmitting(true);
    try {
      await api.post('/categories', { name: newCatName.trim(), icon: newCatIcon.trim() || undefined });
      showToast(tr('categoryCreated'));
      setNewCatName('');
      setNewCatIcon('');
      loadCategories();
    } catch (e) { showToast(errMsg(e), false); }
    finally { setCatSubmitting(false); }
  };

  const handleDeleteCategory = async (id: string) => {
    if (!confirm(tr('deleteThisCategory'))) return;
    try {
      await api.post(`/categories/${id}/delete`);
      showToast(tr('categoryDeleted'));
      loadCategories();
    } catch (e) { showToast(errMsg(e), false); }
  };

  return (
      <div>
        <form onSubmit={handleCreateCategory} style={{ display: 'flex', gap: '0.75rem', marginBottom: '2rem', flexWrap: 'wrap' }}>
          <input aria-label={tr('newCategoryNameE')}
            type="text"
            placeholder={tr('newCategoryNameE')}
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            style={{ flex: 1, minWidth: 260, padding: '0.75rem 1rem', background: 'var(--overlay-1)', border: '1px solid var(--card-border)', borderRadius: 10, color: 'var(--text-primary)', outline: 'none' }}
          />
          <button
            type="submit"
            disabled={catSubmitting}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem 1.4rem', borderRadius: 10, background: '#10b981', border: 'none', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
          >
            <Plus size={16} />{' '}{tr('addCategory')}
          </button>
        </form>

        <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 16, overflow: 'hidden' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 100px 100px', padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--card-border)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            <span>{tr('categoryName')}</span>
            <span>{tr('slug')}</span>
            <span>{tr('courses')}</span>
            <span>{tr('action')}</span>
          </div>
          {categories.map((cat) => (
            <div key={cat.id} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 100px 100px', padding: '0.9rem 1.25rem', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
              <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{cat.name}</div>
              <div style={{ fontSize: '0.82rem', color: 'var(--info)', fontFamily: 'monospace' }}>{cat.slug}</div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{cat._count?.courses ?? 0}</div>
              <div>
                <button onClick={() => handleDeleteCategory(cat.id)} style={{ padding: '0.35rem 0.65rem', borderRadius: 6, background: 'rgba(239,68,68,0.2)', border: '1px solid rgba(239,68,68,0.4)', color: 'var(--error)', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer' }}>
                  {tr('delete')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
  );
}
