import React from 'react';

/** Plain frame for the pages an LMS shows in its own window or iframe. */
export default function LtiShell({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.5rem',
        background: 'var(--bg-primary)',
        color: 'var(--text-primary)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 560,
          background: 'var(--card-bg)',
          border: '1px solid var(--card-border)',
          borderRadius: 16,
          padding: '1.75rem',
        }}
      >
        {title && <h1 style={{ fontSize: '1.25rem', margin: '0 0 1rem' }}>{title}</h1>}
        {children}
      </div>
    </main>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <div style={{ textAlign: 'center' }} role="status">
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: '50%',
          border: '3px solid var(--accent)',
          borderTopColor: 'transparent',
          animation: 'lti-spin 0.8s linear infinite',
          margin: '0 auto 1rem',
        }}
      />
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', margin: 0 }}>{label}</p>
      <style>{`@keyframes lti-spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

export const buttonStyle: React.CSSProperties = {
  background: 'var(--accent)',
  color: '#fff',
  border: 'none',
  borderRadius: 10,
  padding: '0.7rem 1.2rem',
  fontWeight: 600,
  cursor: 'pointer',
};
