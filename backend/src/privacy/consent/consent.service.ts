import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PrivacySettings } from '../privacy.settings';
import { CONSENT_PURPOSE, ConsentPurpose } from '../privacy.constants';
import { RequestContext } from '../sessions';

export interface ConsentEntry {
  purpose: ConsentPurpose;
  granted: boolean;
  version?: string | null;
}

export interface ConsentState {
  granted: boolean;
  version: string | null;
  recorded_at: Date;
  source: string;
}

/** The newest record per purpose wins. Exported for unit tests. */
export function resolveConsents(
  rows: {
    purpose: string;
    granted: boolean;
    version: string | null;
    recorded_at: Date;
    source: string;
  }[],
): Record<string, ConsentState> {
  const out: Record<string, ConsentState> = {};
  for (const r of rows) {
    const seen = out[r.purpose];
    if (!seen || r.recorded_at > seen.recorded_at) {
      out[r.purpose] = {
        granted: r.granted,
        version: r.version,
        recorded_at: r.recorded_at,
        source: r.source,
      };
    }
  }
  return out;
}

/** Consent records (D-03): what each person agreed to, which version, when and how. */
@Injectable()
export class ConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: PrivacySettings,
  ) {}

  async record(
    userId: string,
    entries: ConsentEntry[],
    source: string,
    ctx: RequestContext = {},
    tx: Prisma.TransactionClient = this.prisma,
  ) {
    if (!entries.length) return;
    const now = new Date();
    await tx.consentRecord.createMany({
      data: entries.map((e, i) => ({
        user_id: userId,
        purpose: e.purpose,
        granted: e.granted,
        version: e.version ?? null,
        source,
        ip: ctx.ip ?? null,
        user_agent: ctx.userAgent ?? null,
        // Keep the order of entries recorded in one call
        recorded_at: new Date(now.getTime() + i),
      })),
    });
  }

  /** Terms and privacy notice at their current versions, as one acceptance. */
  currentLegalAcceptance(): ConsentEntry[] {
    return [
      {
        purpose: CONSENT_PURPOSE.TERMS,
        granted: true,
        version: this.settings.termsVersion,
      },
      {
        purpose: CONSENT_PURPOSE.PRIVACY,
        granted: true,
        version: this.settings.privacyVersion,
      },
    ];
  }

  async current(userId: string): Promise<Record<string, ConsentState>> {
    const rows = await this.prisma.consentRecord.findMany({
      where: { user_id: userId },
      select: {
        purpose: true,
        granted: true,
        version: true,
        recorded_at: true,
        source: true,
      },
      orderBy: { recorded_at: 'asc' },
    });
    return resolveConsents(rows);
  }

  /** True when the user has accepted the terms and privacy notice now in force. */
  hasCurrentLegalAcceptance(consents: Record<string, ConsentState>): boolean {
    const terms = consents[CONSENT_PURPOSE.TERMS];
    const privacy = consents[CONSENT_PURPOSE.PRIVACY];
    return (
      !!terms?.granted &&
      terms.version === this.settings.termsVersion &&
      !!privacy?.granted &&
      privacy.version === this.settings.privacyVersion
    );
  }
}
