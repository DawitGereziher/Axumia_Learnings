import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { NotificationsService } from './notifications.service';
import { NotificationsProcessor } from './notifications.processor';
import { QUEUE_NOTIFICATIONS } from '../queue/queue.constants';
import { NotificationsInboxModule } from './inbox/notifications-inbox.module';
import { NotificationDigestService } from './digest/notification-digest.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: QUEUE_NOTIFICATIONS }),
    NotificationsInboxModule,
  ],
  providers: [
    NotificationsService,
    NotificationsProcessor,
    NotificationDigestService,
  ],
  exports: [NotificationsService, NotificationsInboxModule],
})
export class NotificationsModule {}
