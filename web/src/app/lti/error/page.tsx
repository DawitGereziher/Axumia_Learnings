'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import LtiShell from '@/components/lti/LtiShell';
import { useTranslations } from 'next-intl';

const MESSAGES: Record<string, string> = {
  LTI_CODE_INVALID: 'This launch has expired. Open the activity again from your course.',
  BAD_STATE: 'This launch could not be confirmed. Open the activity again from your course.',
  STATE_REUSED: 'This launch was already used. Open the activity again from your course.',
  BAD_TOKEN: 'Your learning platform sent a launch Axumia could not verify. Ask your administrator.',
  BAD_ISSUER: 'Your learning platform sent a launch Axumia could not verify. Ask your administrator.',
  BAD_LAUNCH: 'Your learning platform sent an incomplete launch. Ask your administrator.',
  BAD_TARGET: 'This link points to the wrong address. Ask your instructor to set it up again.',
  AMBIGUOUS_PLATFORM: 'Your learning platform is registered more than once. Ask your administrator.',
  ACCOUNT_DISABLED: 'This Axumia account is disabled. Contact Axumia support.',
  NO_COURSE: 'This link does not point to a course yet. Ask your instructor to set it up again.',
  NO_LESSON: 'The lesson this link points to is no longer available. Ask your instructor.',
  NOT_LICENSED: 'Your institution has not added this course. Ask your course administrator.',
  NO_RESOURCE: 'This link does not point to a course yet. Ask your instructor to set it up again.',
  SESSION_ENDED: 'Your session in this window has ended. Open the activity again from your course.',
  UNKNOWN_PLATFORM: 'Your learning platform is not registered with Axumia. Ask your administrator.',
  LTI_DEEP_LINK_EXPIRED: 'This selection has expired. Start again from your course.',
};

function LtiErrorInner() {
  const t = useTranslations('pages.ltiError');
  const code = useSearchParams().get('code') ?? 'LAUNCH_FAILED';
  const message =
    MESSAGES[code] ?? 'The course could not be opened. Open the activity again from your course.';
  return (
    <LtiShell title={t('weCouldnTOpen')}>
      <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6, margin: '0 0 1rem' }}>{message}</p>
      <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', margin: 0 }}>{t('reference', { code: code ?? '' })}</p>
    </LtiShell>
  );
}

export default function LtiErrorPage() {
  return (
    <Suspense>
      <LtiErrorInner />
    </Suspense>
  );
}
