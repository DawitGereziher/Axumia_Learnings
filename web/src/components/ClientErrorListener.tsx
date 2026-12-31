'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/clientErrors';

/** Reports uncaught errors and rejected promises outside React's render (see lib/clientErrors). */
export default function ClientErrorListener() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      // Errors from scripts on other sites (browser extensions) carry no details: skip them
      if (!e.error && e.message === 'Script error.') return;
      reportClientError(e.error ?? new Error(e.message));
    };
    const onRejection = (e: PromiseRejectionEvent) => reportClientError(e.reason);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}
