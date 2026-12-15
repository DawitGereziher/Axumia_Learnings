/**
 * Command line entry for KycBackfillService (phase 7). Needs only the database and
 * ENCRYPTION_KEY, so it can run as a one-off job next to a live deployment.
 *
 *   npm run privacy:backfill-kyc             # count what would move
 *   npm run privacy:backfill-kyc -- --apply  # encrypt it and clear the old columns
 */
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { KycVaultService } from './kyc-vault.service';
import { KycBackfillService } from './kyc-backfill.service';

async function main() {
  const apply = process.argv.includes('--apply');
  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    const vault = new KycVaultService(prisma, new ConfigService(process.env));
    const report = await new KycBackfillService(prisma, vault).run({ apply });
    console.log(JSON.stringify(report, null, 2));
    if (!apply) {
      console.log('Nothing was written. Run again with --apply to move them.');
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
