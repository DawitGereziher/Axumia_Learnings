import { Module, Global } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import {
  QUEUE_NOTIFICATIONS,
  QUEUE_TRANSCODING,
  QUEUE_PAYOUTS,
  QUEUE_HELP_SESSIONS,
  QUEUE_INTEGRATIONS,
  QUEUE_PRIVACY,
  QUEUE_BOOKINGS,
} from './queue.constants';
import { buildRedisConnection } from '../config/redis.config';

/**
 * QueueModule — globally available BullMQ queues + their worker processors.
 * @Global() means any module can inject queues without importing QueueModule explicitly.
 *
 * Queues:
 *   - notifications  → email + SMS jobs (NotificationsProcessor, in NotificationsModule)
 *   - transcoding    → video HLS transcoding jobs (ffmpeg / MediaConvert)
 *   - payouts        → recurring finance jobs (FinanceProcessor, in FinanceModule)
 *   - help-sessions  → help-session auto-confirm (HelpSessionsProcessor, in HelpRequestsModule)
 *   - integrations   → xAPI forwarding and LTI scores (IntegrationsProcessor, in IntegrationsModule)
 */
@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        connection: buildRedisConnection(config),
        defaultJobOptions: {
          removeOnComplete: { count: 100 },
          removeOnFail: { count: 500 },
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
        },
      }),
      inject: [ConfigService],
    }),
    BullModule.registerQueue(
      { name: QUEUE_NOTIFICATIONS },
      { name: QUEUE_TRANSCODING },
      { name: QUEUE_PAYOUTS },
      { name: QUEUE_HELP_SESSIONS },
      { name: QUEUE_INTEGRATIONS },
      { name: QUEUE_PRIVACY },
      { name: QUEUE_BOOKINGS },
    ),
  ],
  // Workers live in their feature modules; only one consumer per queue.
  providers: [],
  exports: [BullModule],
})
export class QueueModule {}
