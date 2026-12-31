'use client';

import React from 'react';
import { useTheme } from '@/context/ThemeContext';
import { Sun, Moon } from 'lucide-react';
import { useTranslations } from 'next-intl';

export default function ThemeToggle() {
  const t = useTranslations('ui.themeToggle');
  const { theme, toggleTheme } = useTheme();

  const isLight = theme === 'light';

  return (
    <button
      id="theme-toggle-btn"
      onClick={toggleTheme}
      title={isLight ? t('switchToDarkMode') : t('switchToLightMode')}
      aria-label={isLight ? t('switchToDarkMode') : t('switchToLightMode')}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 36,
        height: 36,
        borderRadius: 10,
        background: isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.06)',
        border: isLight ? '1px solid rgba(0, 0, 0, 0.12)' : '1px solid rgba(255, 255, 255, 0.12)',
        color: isLight ? '#0f172a' : 'var(--warning)',
        cursor: 'pointer',
        transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
        padding: 0,
        flexShrink: 0,
      }}
      onMouseEnter={e => {
        e.currentTarget.style.transform = 'scale(1.05)';
      }}
      onMouseLeave={e => {
        e.currentTarget.style.transform = 'scale(1)';
      }}
    >
      {isLight ? (
        <Moon size={18} style={{ transition: 'transform 0.3s ease' }} />
      ) : (
        <Sun size={18} style={{ transition: 'transform 0.3s ease' }} />
      )}
    </button>
  );
}
