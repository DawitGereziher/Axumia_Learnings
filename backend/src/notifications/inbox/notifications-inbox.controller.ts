import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { NotificationsInboxService } from './notifications-inbox.service';

/** The signed-in user's own in-app notifications. */
@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsInboxController {
  constructor(private readonly inbox: NotificationsInboxService) {}

  @Get()
  @ApiOperation({ summary: 'My notifications, newest first (30 a page)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({
    name: 'locale',
    required: false,
    description:
      'Language to show entries in; defaults to the account language',
  })
  list(
    @CurrentUser('id') userId: string,
    @Query('page') page?: string,
    @Query('locale') locale?: string,
  ) {
    const lang =
      locale && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(locale)
        ? locale
        : undefined;
    return this.inbox.list(userId, page, lang);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'How many of my notifications are unread' })
  unreadCount(@CurrentUser('id') userId: string) {
    return this.inbox.unreadCount(userId);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark one of my notifications read' })
  markRead(
    @CurrentUser('id') userId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.inbox.markRead(userId, id);
  }

  @Post('read-all')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark all my notifications read' })
  markAllRead(@CurrentUser('id') userId: string) {
    return this.inbox.markAllRead(userId);
  }
}
