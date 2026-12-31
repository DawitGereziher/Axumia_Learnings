'use client';

import { useTranslations } from 'next-intl';

/**
 * WCAG 2.4.1 Bypass Blocks: the first thing a keyboard user reaches. Jumps to the page's
 * <main>, or its first heading when a page has none, and moves focus there.
 */
export default function SkipLink() {
  const t = useTranslations('a11y');
  return (
    <a
      href="#main-content"
      className="skip-link"
      onClick={(e) => {
        const target =
          document.getElementById('main-content') ??
          document.querySelector('main') ??
          document.querySelector('h1');
        if (!target) return;
        e.preventDefault();
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        (target as HTMLElement).focus();
        target.scrollIntoView({ block: 'start' });
      }}
    >
      {t('skipToContent')}
    </a>
  );
}
