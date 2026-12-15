import React from 'react';

/** The highlighted, underlined word in a heading. The underline is decoration only. */
export default function Highlight({ children, color = 'var(--gold)' }: { children: React.ReactNode; color?: string }) {
  return (
    <span style={{ position: 'relative', display: 'inline-block', color }}>
      {children}
      <svg aria-hidden="true" focusable="false" style={{ position: 'absolute', bottom: -6, insetInlineStart: 0, width: '100%', height: 10 }} viewBox="0 0 100 20" preserveAspectRatio="none">
        <path d="M0 15 Q50 0 100 15" stroke="currentColor" strokeWidth="3.5" fill="none" strokeLinecap="round" />
      </svg>
    </span>
  );
}
