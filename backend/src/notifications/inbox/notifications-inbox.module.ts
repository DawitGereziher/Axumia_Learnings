import { Global, Module } from '@nestjs/common';
import { NotificationsInboxService } from './notifications-inbox.service';
import { NotificationsInboxController } from './notifications-inbox.controller';
import { AdminAlertsService } from '../admin-alerts.service';

/**
 * Global, so every feature that already sends an email can also write the in-app entry without
 * changing its module's imports. The notifications queue comes from the global QueueModule.
 */
@Global()
@Module({
  providers: [NotificationsInboxService, AdminAlertsService],
  controllers: [NotificationsInboxController],
  exports: [NotificationsInboxService, AdminAlertsService],
})
export class NotificationsInboxModule {}
