'use client';

import React from 'react';
import { Video, Clock, AlertTriangle, CheckCircle2, XCircle, Shield, ShieldAlert } from 'lucide-react';
import { useTranslations, useFormatter } from 'next-intl';

interface SessionMonitoringIndicatorProps {
  platform?: string | null;
  sessionStartedAt?: string | null;
  sessionEndedAt?: string | null;
  sessionDurationM?: number | null;
  sessionFlag?: string | null;
}

export default function SessionMonitoringIndicator({
  platform,
  sessionStartedAt,
  sessionEndedAt,
  sessionDurationM,
  sessionFlag,
}: SessionMonitoringIndicatorProps) {
  const format = useFormatter();
  const t = useTranslations('ui.settingsSessionMonitoringIndicator');
  if (!platform && !sessionFlag) {
    return null;
  }

  const getPlatformInfo = () => {
    if (!platform) return null;
    const isZoom = platform === 'zoom';
    return {
      name: isZoom ? 'Zoom' : 'Google Meet',
      color: isZoom ? '#2D8CFF' : '#4285F4',
      icon: isZoom ? '🎥' : '📹',
    };
  };

  const getFlagInfo = () => {
    const flags: Record<string, { label: string; color: string; icon: React.ReactNode; description: string }> = {
      short_session: {
        label: 'Short Session',
        color: 'var(--warning)',
        icon: <AlertTriangle size={12} />,
        description: 'Session was 70-90% of booked duration',
      },
      early_end: {
        label: 'Early End',
        color: 'var(--error)',
        icon: <XCircle size={12} />,
        description: 'Session was less than 70% of booked duration',
      },
      no_start: {
        label: 'No Start',
        color: 'var(--error)',
        icon: <XCircle size={12} />,
        description: 'Session was never started',
      },
      unmonitored: {
        label: 'Unmonitored',
        color: 'var(--text-muted)',
        icon: <ShieldAlert size={12} />,
        description: 'Session could not be monitored',
      },
    };
    return sessionFlag ? flags[sessionFlag] : null;
  };

  const platformInfo = getPlatformInfo();
  const flagInfo = getFlagInfo();

  const isMonitored = !sessionFlag || sessionFlag === 'short_session';
  const hasMonitoringData = sessionStartedAt || sessionDurationM;

  return (
    <div style={{
      background: 'var(--overlay-1)',
      border: '1px solid var(--card-border)',
      borderRadius: 10,
      padding: '0.85rem 1rem',
      marginTop: '0.75rem',
    }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
        <Video size={14} style={{ color: 'var(--success)' }} />
        <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
          {t('sessionMonitoring')}
        </span>
        {isMonitored ? (
          <CheckCircle2 size={12} style={{ color: 'var(--success)' }} />
        ) : (
          <AlertTriangle size={12} style={{ color: flagInfo?.color || 'var(--warning)' }} />
        )}
      </div>

      {/* Platform Info */}
      {platformInfo && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
          <span style={{ fontSize: '1rem' }}>{platformInfo.icon}</span>
          <span style={{ fontSize: '0.85rem', color: 'var(--text-primary)', fontWeight: 500 }}>
            {platformInfo.name}
          </span>
        </div>
      )}

      {/* Duration Info */}
      {hasMonitoringData && (
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
          {sessionDurationM !== null && sessionDurationM !== undefined && (
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <Clock size={12} />
              {t('duration')}{' '}<strong style={{ color: 'var(--text-secondary)' }}>{sessionDurationM}m</strong>
            </span>
          )}
          {sessionStartedAt && (
            <span>
              {t('started')}{' '}<strong style={{ color: 'var(--text-secondary)' }}>{format.dateTime(new Date(sessionStartedAt), { hour: '2-digit', minute: '2-digit' })}</strong>
            </span>
          )}
        </div>
      )}

      {/* Flag Warning */}
      {flagInfo && (
        <div style={{
          marginTop: '0.5rem',
          padding: '0.5rem 0.75rem',
          background: `${flagInfo.color}15`,
          border: `1px solid ${flagInfo.color}30`,
          borderRadius: 6,
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
        }}>
          <span style={{ color: flagInfo.color }}>{flagInfo.icon}</span>
          <div>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: flagInfo.color }}>
              {flagInfo.label}
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginInlineStart: '0.5rem' }}>
              {flagInfo.description}
            </span>
          </div>
        </div>
      )}

      {/* Unmonitored State */}
      {!hasMonitoringData && !sessionFlag && (
        <div style={{
          marginTop: '0.5rem',
          padding: '0.5rem 0.75rem',
          background: 'rgba(100,116,139,0.1)',
          border: '1px solid rgba(100,116,139,0.2)',
          borderRadius: 6,
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
        }}>
          <ShieldAlert size={12} style={{ color: 'var(--text-muted)' }} />
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {t('waitingForSessionData')}
          </span>
        </div>
      )}
    </div>
  );
}