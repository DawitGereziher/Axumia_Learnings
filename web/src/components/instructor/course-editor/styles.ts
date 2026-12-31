import type React from 'react';

/** Shared look of the course editor's panels; colours come from the theme variables. */
export const panel: React.CSSProperties = {
  background: 'var(--card-bg, var(--bg-secondary))',
  border: '1px solid var(--card-border)',
  borderRadius: 14,
  padding: '1.5rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '1.1rem',
};
export const panelTitle: React.CSSProperties = {
  fontFamily: 'Outfit, sans-serif',
  fontSize: '1.25rem',
  fontWeight: 700,
  margin: 0,
  color: 'var(--text-primary)',
};
export const label: React.CSSProperties = {
  display: 'block',
  fontWeight: 600,
  fontSize: '0.88rem',
  marginBottom: '0.35rem',
  color: 'var(--text-primary)',
};
export const hint: React.CSSProperties = { fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0.3rem 0 0' };
export const field: React.CSSProperties = { width: '100%' };
export const smallButton: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '0.3rem 0.65rem',
  borderRadius: 8,
  background: 'var(--bg-primary)',
  color: 'var(--text-primary)',
  border: '1px solid var(--card-border)',
  cursor: 'pointer',
  fontSize: '0.8rem',
  fontWeight: 600,
  minHeight: 32,
};
export const iconButton: React.CSSProperties = {
  ...smallButton,
  padding: 0,
  width: 32,
  justifyContent: 'center',
};
export const dangerButton: React.CSSProperties = {
  ...smallButton,
  color: '#b91c1c',
  borderColor: 'rgba(185,28,28,0.35)',
};
