'use client';

import React, { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

type Provider = 'google' | 'facebook' | 'microsoft' | 'apple';
type Enabled = Record<Provider, boolean>;

/** Until the API answers, show what was always shown (Google, Facebook). */
const DEFAULT_ENABLED: Enabled = { google: true, facebook: true, microsoft: false, apple: false };
const ORDER: Provider[] = ['google', 'microsoft', 'apple', 'facebook'];

// One request per page load, shared by the sign-in and sign-up pages.
let providersRequest: Promise<Enabled | null> | null = null;

function loadProviders(): Promise<Enabled | null> {
  if (!providersRequest) {
    providersRequest = fetch(`${API}/auth/providers`, { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: Partial<Enabled> | null) =>
        body && typeof body === 'object'
          ? {
              google: body.google === true,
              facebook: body.facebook === true,
              microsoft: body.microsoft === true,
              apple: body.apple === true,
            }
          : null,
      )
      .catch(() => null)
      .then((result) => {
        if (!result) providersRequest = null; // try again on the next visit
        return result;
      });
  }
  return providersRequest;
}

const buttonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '0.6rem',
  fontSize: '0.85rem',
  fontWeight: 600,
  padding: '0.65rem 1rem',
  borderRadius: 999,
  background: 'var(--card-bg)',
  border: '1px solid var(--card-border)',
  color: 'var(--text-primary)',
  textDecoration: 'none',
  boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
  transition: 'all 0.2s ease',
};

function Icon({ provider }: { provider: Provider }) {
  switch (provider) {
    case 'google':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#EA4335"
            d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.1 9 5 12 5z"
          />
          <path
            fill="#4285F4"
            d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.9z"
          />
          <path
            fill="#FBBC05"
            d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3L1.9 7.3C.7 9.7 0 10.8 0 12.5s.7 2.8 1.9 5.2l3.7-2.9z"
          />
          <path
            fill="#34A853"
            d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.1-6.4-5.2L1.9 16c1.8 3.7 5.6 6.3 10.1 6.3z"
          />
        </svg>
      );
    case 'facebook':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="#1877F2" aria-hidden="true">
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
        </svg>
      );
    case 'microsoft':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="1" y="1" width="10.5" height="10.5" fill="#F25022" />
          <rect x="12.5" y="1" width="10.5" height="10.5" fill="#7FBA00" />
          <rect x="1" y="12.5" width="10.5" height="10.5" fill="#00A4EF" />
          <rect x="12.5" y="12.5" width="10.5" height="10.5" fill="#FFB900" />
        </svg>
      );
    case 'apple':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
        </svg>
      );
  }
}

/**
 * Social sign-in buttons. Each starts the provider's flow on the API (/auth/<provider>), which
 * comes back to /oauth-success. Only providers the API has switched on are shown (GET /auth/providers).
 */
export default function SsoButtons() {
  const t = useTranslations('ui.ssoButtons');
  const [enabled, setEnabled] = useState<Enabled>(DEFAULT_ENABLED);

  useEffect(() => {
    let active = true;
    void loadProviders().then((result) => {
      if (active && result) setEnabled(result);
    });
    return () => {
      active = false;
    };
  }, []);

  const shown = ORDER.filter((p) => enabled[p]);
  if (shown.length === 0) return null;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1.25rem' }}>
      {shown.map((provider) => (
        <a
          key={provider}
          id={`sso-${provider}`}
          href={`${API}/auth/${provider}`}
          style={buttonStyle}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = 'var(--accent)';
            e.currentTarget.style.transform = 'translateY(-1px)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = 'var(--card-border)';
            e.currentTarget.style.transform = 'none';
          }}
        >
          <Icon provider={provider} />
          <span>{t(provider)}</span>
        </a>
      ))}
    </div>
  );
}
