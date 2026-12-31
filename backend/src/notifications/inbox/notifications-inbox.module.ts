import { Global, Module } from '@nestjs/common';
import { NotificationsInboxService } from './notifications-inbox.service';
import { NotificationsInboxController } from './notifications-inbox.controller';
import { AdminAlertsService } from '../admin-alerts.service';
import { NotificationPreferencesService } from '../preferences/notification-preferences.service';
import { NotificationPreferencesController } from '../preferences/notification-preferences.controller';
import { PushService } from '../push/push.service';

/**
 * Global, so every feature that already sends an email can also write the in-app entry without
 * changing its module's imports. The notifications queue comes from the global QueueModule.
 */
@Global()
@Module({
  providers: [
    NotificationsInboxService,
    AdminAlertsService,
    NotificationPreferencesService,
    PushService,
  ],
  // Settings first, so GET /notifications/settings isn't read as an inbox route
  controllers: [
    NotificationPreferencesController,
    NotificationsInboxController,
  ],
  exports: [
    NotificationsInboxService,
    AdminAlertsService,
    NotificationPreferencesService,
    PushService,
  ],
})
export class NotificationsInboxModule {}
