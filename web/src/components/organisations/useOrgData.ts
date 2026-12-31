'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { authFetch } from '@/lib/auth';

/** Loads an organisation page's data once the person is signed in; 403 and 404 read as "not yours". */
export function useOrgData<T>(path: string, back: string) {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState<false | 'denied' | 'error'>(false);

  useEffect(() => {
    if (!isLoading && !user) router.push(`/login?redirect=${encodeURIComponent(back)}`);
  }, [isLoading, user, router, back]);

  const load = useCallback(() => {
    authFetch(path)
      .then((r) => {
        if (r.status === 403 || r.status === 404) { setFailed('denied'); return null; }
        return r.ok ? r.json() : Promise.reject(r);
      })
      .then((d) => { if (d) setData(d as T); })
      .catch(() => setFailed('error'));
  }, [path]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (user) load();
  }, [user, load]);

  return { data, failed, loading: isLoading || (!data && !failed), reload: load };
}

export const birr = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
