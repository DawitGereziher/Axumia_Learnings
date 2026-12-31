'use client';
/**
 * ApiInitializer.tsx
 *
 * Wires the global toast system and session-expiry handler
 * into the centralized API client (api.ts).
 *
 * Must be rendered inside both <ToastProvider> and <AuthProvider>.
 * Place it as a child of <ToastProvider> in layout.tsx.
 */

import { useEffect } from 'react';
import { initApiClient } from '@/lib/api';
import { useToast } from '@/components/Toast';
import { useTranslations } from 'next-intl';

export default function ApiInitializer() {
  const t = useTranslations('ui.apiInitializer');
  const { error: toastError } = useToast();

  useEffect(() => {
    initApiClient({
      onError: (message) => {
        toastError(message);
      },
      onSessionExpired: () => {
        toastError(t('yourSessionHasExpired'));
      },
    });
  }, [toastError]);

  return null;
}
