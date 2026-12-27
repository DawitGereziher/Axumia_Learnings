import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../identity/identity.decorators';
import { PushService } from '../push/push.service';
import {
  RegisterPushDeviceDto,
  UnregisterPushDeviceDto,
  UpdateNotificationSettingsDto,
} from './notification-preferences.dto';
import { NotificationPreferencesService } from './notification-preferences.service';

/** What the signed-in user hears about and where (platform checklist part 8). */
@ApiTags('Notifications')
@Controller('notifications')
export class NotificationPreferencesController {
  constructor(
    private readonly preferences: NotificationPreferencesService,
    private readonly push: PushService,
  ) {}

  @Get('settings')
  @ApiOperation({ summary: 'My notification settings' })
  async getSettings(@CurrentUser('id') userId: string) {
    return {
      ...(await this.preferences.get(userId)),
      pushAvailable: this.push.enabled,
    };
  }

  @Put('settings')
  @ApiOperation({
    summary:
      'Change which kinds of notification reach me by email or push, and my digest',
  })
  async updateSettings(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateNotificationSettingsDto,
  ) {
    return {
      ...(await this.preferences.update(userId, dto)),
      pushAvailable: this.push.enabled,
    };
  }

  /**
   * The link in an email footer, and the address mail apps call for one-click unsubscribe
   * (RFC 8058, which sends the token in the query). Needs no sign-in: the token itself names
   * the person and the one kind of email it stops.
   */
  @Public()
  @Post('unsubscribe')
  @HttpCode(200)
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 60, ttl: 60_000 },
  })
  @ApiOperation({
    summary: 'Stop one kind of email, from the link in that email',
  })
  @ApiQuery({ name: 'token', required: false })
  unsubscribe(
    @Query('token') queryToken?: string,
    // Mail apps post the form field List-Unsubscribe=One-Click, so the body is read loosely
    @Body() body?: Record<string, unknown>,
  ) {
    const fromBody = typeof body?.token === 'string' ? body.token : undefined;
    const token = (fromBody ?? queryToken ?? '').slice(0, 300);
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
      throw new BadRequestException('This unsubscribe link is not valid.');
    }
    return this.preferences.unsubscribe(token);
  }

  @Post('devices')
  @ApiOperation({
    summary: 'Register this phone or browser for push notifications',
  })
  registerDevice(
    @CurrentUser('id') userId: string,
    @Body() dto: RegisterPushDeviceDto,
  ) {
    return this.push.registerDevice(userId, dto.token, dto.platform);
  }

  @Delete('devices')
  @HttpCode(200)
  @ApiOperation({ summary: 'Stop push notifications to this phone or browser' })
  unregisterDevice(
    @CurrentUser('id') userId: string,
    @Body() dto: UnregisterPushDeviceDto,
  ) {
    return this.push.unregisterDevice(userId, dto.token);
  }
}
