/**
 * Command line entry for FinanceBackfillService. Builds only what it needs (no Redis, no
 * HTTP server), so it can run as a one-off job next to a live deployment.
 *
 *   npm run finance:backfill             # report what would be written
 *   npm run finance:backfill -- --apply  # write it
 */
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { FinanceSettings } from '../finance.settings';
import { LedgerService } from '../ledger/ledger.service';
import { PayoutsService } from '../payouts/payouts.service';
import { FinanceBackfillService } from './finance-backfill.service';

async function main() {
  const apply = process.argv.includes('--apply');
  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    const config = new ConfigService(process.env);
    const settings = new FinanceSettings(config);
    const ledger = new LedgerService(prisma);
    // The backfill sends no e-mail, so the notification queue is a no-op here.
    const noQueue = { add: () => Promise.resolve(undefined) };
    const payouts = new PayoutsService(
      prisma,
      ledger,
      settings,
      config,
      noQueue as never,
    );
    const report = await new FinanceBackfillService(
      prisma,
      ledger,
      payouts,
      settings,
    ).run({ apply });
    console.log(JSON.stringify(report, null, 2));
    if (apply) {
      const unbalanced = (await ledger.trialBalance()).filter(
        (row) => row.total !== 0n,
      );
      if (unbalanced.length) {
        console.error(
          'Ledger does not balance after the backfill:',
          unbalanced,
        );
        process.exitCode = 1;
      }
    } else {
      console.log(
        'Nothing was written. Run again with --apply to write these entries.',
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
