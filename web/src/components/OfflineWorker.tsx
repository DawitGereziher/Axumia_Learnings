'use client';

import { useEffect } from 'react';

// Registers public/sw.js in production so saved practice opens without a connection.
export default function OfflineWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  }, []);
  return null;
}
