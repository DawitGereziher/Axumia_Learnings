import { PrismaService } from '../../prisma/prisma.service';
import { KycApplication, KycVaultService } from './kyc-vault.service';

export interface KycBackfillReport {
  apply: boolean;
  profiles_with_plain_text: number;
  moved: number;
  already_encrypted_merged: number;
  cleared: number;
}

/**
 * Moves identity check applications from the old plain-text columns of instructor_profiles
 * into the encrypted instructor_kyc table, then clears the old columns. Safe to run again:
 * a profile with nothing left in the old columns is skipped.
 */
export class KycBackfillService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vault: KycVaultService,
  ) {}

  async run({ apply }: { apply: boolean }): Promise<KycBackfillReport> {
    const legacy = await this.prisma.instructorProfile.findMany({
      where: {
        OR: [
          { kyc_data: { not: null as never } },
          { fayda_fan_number: { not: null } },
          { tin_number: { not: null } },
          { kyc_docs: { isEmpty: false } },
        ],
      },
      select: {
        id: true,
        kyc_submitted_at: true,
        created_at: true,
        kyc_data: true,
        kyc_docs: true,
        fayda_fan_number: true,
        tin_number: true,
      },
    });

    const report: KycBackfillReport = {
      apply,
      profiles_with_plain_text: legacy.length,
      moved: 0,
      already_encrypted_merged: 0,
      cleared: 0,
    };
    if (!apply) return report;

    for (const row of legacy) {
      const old = (row.kyc_data ?? {}) as Record<string, unknown>;
      const fromColumns: KycApplication = {
        ...(old as KycApplication),
        fayda_fan_number:
          (old.fayda_fan_number as string) || row.fayda_fan_number,
        tin_number: (old.tin_number as string) || row.tin_number,
        other_docs: [
          ...((old.other_docs as string[]) ?? []),
          ...(row.kyc_docs ?? []),
        ],
      };
      const existing = await this.vault.read(row.id);
      // A newer encrypted application wins; old values only fill its gaps.
      const merged: KycApplication = existing
        ? {
            ...fromColumns,
            ...Object.fromEntries(
              Object.entries(existing).filter(([, v]) => v != null && v !== ''),
            ),
            other_docs: [
              ...(existing.other_docs ?? []),
              ...(fromColumns.other_docs ?? []),
            ],
          }
        : fromColumns;
      const sealed = this.vault.sealed(merged);
      const submittedAt = row.kyc_submitted_at ?? row.created_at;

      await this.prisma.$transaction([
        this.prisma.instructorKyc.upsert({
          where: { profile_id: row.id },
          create: { profile_id: row.id, ...sealed, submitted_at: submittedAt },
          update: sealed,
        }),
        this.prisma.instructorProfile.update({
          where: { id: row.id },
          data: {
            kyc_data: null as never,
            kyc_docs: [],
            fayda_fan_number: null,
            tin_number: null,
          },
          select: { id: true },
        }),
      ]);
      if (existing) report.already_encrypted_merged += 1;
      else report.moved += 1;
      report.cleared += 1;
    }
    return report;
  }
}
