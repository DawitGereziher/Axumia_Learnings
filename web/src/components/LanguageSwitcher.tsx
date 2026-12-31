'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Globe, Check } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { direction } from '@/i18n/locales';

/**
 * Language menu (phase 6). A disclosure button with a list of languages, each written
 * in its own script with its own lang and dir, so screen readers pronounce it right.
 * Flags are not used: a flag is a country, not a language.
 */
export default function LanguageSwitcher() {
  const t = useTranslations('language');
  const { language, setLanguage, languageOptions, currentLanguageOption } = useLanguage();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    // Move focus to the chosen language when the list opens
    ref.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const onListKey = (e: React.KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === 'Home' ? 0
      : e.key === 'End' ? items.length - 1
      : e.key === 'ArrowDown' ? (index + 1) % items.length
      : (index - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        ref={buttonRef}
        onClick={() => setOpen(!open)}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={t('current', { name: currentLanguageOption.nativeName })}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '6px 12px',
          background: 'rgba(212,175,55,0.08)',
          border: '1px solid rgba(212,175,55,0.3)',
          borderRadius: '20px',
          color: 'var(--text-primary)',
          fontSize: '0.8rem',
          fontWeight: 600,
          cursor: 'pointer',
          transition: 'all 0.2s ease',
        }}
      >
        <Globe size={14} aria-hidden="true" />
        <span lang={currentLanguageOption.code}>{currentLanguageOption.nativeName}</span>
        <span aria-hidden="true" style={{ fontSize: '0.65rem', color: 'var(--gold)' }}>▼</span>
      </button>

      {open && (
        <ul
          id={listId}
          aria-label={t('choose')}
          onKeyDown={onListKey}
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            insetInlineEnd: 0,
            minWidth: '170px',
            margin: 0,
            listStyle: 'none',
            background: 'var(--dropdown-bg)',
            border: '1px solid rgba(212,175,55,0.3)',
            borderRadius: '14px',
            padding: '6px',
            boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
            zIndex: 200,
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          {languageOptions.map((opt) => {
            const selected = language === opt.code;
            return (
              <li key={opt.code}>
                <button
                  type="button"
                  lang={opt.code}
                  dir={direction(opt.code)}
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => {
                    setOpen(false);
                    buttonRef.current?.focus();
                    if (!selected) setLanguage(opt.code);
                  }}
                  className="menu-item"
                  style={{
                    display: 'flex',
                    width: '100%',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: 'none',
                    background: selected ? 'rgba(212,175,55,0.18)' : 'transparent',
                    color: selected ? 'var(--gold)' : 'var(--text-primary)',
                    fontSize: '0.85rem',
                    fontWeight: selected ? 700 : 500,
                    cursor: 'pointer',
                    textAlign: 'start',
                  }}
                >
                  <span style={{ display: 'flex', flexDirection: 'column' }}>
                    <span>{opt.nativeName}</span>
                    {!opt.complete && (
                      // In the reader's current language, so they know what to expect before switching
                      <span lang={language} dir={direction(language)} style={{ fontSize: '0.7rem', fontWeight: 400, color: 'var(--text-secondary)' }}>
                        {t('partial')}
                      </span>
                    )}
                  </span>
                  {selected && <Check size={14} aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
