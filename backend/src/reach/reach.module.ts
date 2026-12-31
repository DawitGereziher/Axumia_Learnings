import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { MasteryModule } from '../mastery/mastery.module';
import { ReachController, ReachHooksController } from './reach.controller';
import { ReachService } from './reach.service';
import { TelegramClient } from './telegram.client';
import { TelegramBotService } from './telegram-bot.service';
import { ReachProcessor, ReachScheduler } from './reach.processor';

// Phase D: data saver, review reminders, the Telegram bot and mini app, SMS (docs/REACH.md).
@Module({
  imports: [PrismaModule, NotificationsModule, MasteryModule],
  controllers: [ReachController, ReachHooksController],
  providers: [
    ReachService,
    TelegramClient,
    TelegramBotService,
    ReachProcessor,
    ReachScheduler,
  ],
  exports: [ReachService],
})
export class ReachModule {}
