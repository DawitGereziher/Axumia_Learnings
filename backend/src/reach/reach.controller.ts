import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { timingSafeEqual } from 'crypto';
import type { Request, Response } from 'express';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { ExternalSessionBridge } from '../identity/external-session.bridge';
import { ReachService } from './reach.service';
import { TelegramBotService, type TgUpdate } from './telegram-bot.service';
import { TelegramClient } from './telegram.client';
import { verifyWebAppInitData } from './reach-rules';

class SettingsDto {
  @IsOptional() @IsBoolean() data_saver?: boolean;
  @IsOptional() @IsIn(['low', 'audio']) saver_mode?: 'low' | 'audio';
  @IsOptional() @IsIn(['none', 'telegram', 'sms']) reminder_channel?:
    'none' | 'telegram' | 'sms';
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(23)
  reminder_hour?: number;
}

class PhoneDto {
  @IsString() @Length(9, 20) phone!: string;
}

class CodeDto {
  @IsString() @Length(6, 6) code!: string;
}

class InitDataDto {
  @IsString() @Length(20, 4096) init_data!: string;
}

class SmsInboundDto {
  @IsString() @Length(9, 20) from!: string;
  @IsString() @MaxLength(500) text!: string;
}

const STRICT = {
  short: { limit: 3, ttl: 1000 },
  long: { limit: 10, ttl: 60_000 },
};

function sameSecret(
  given: string | undefined,
  expected: string | undefined,
): boolean {
  if (!given || !expected || expected.length < 24) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Data saver and reminder settings, phone and Telegram linking (phase D, docs/REACH.md). */
@ApiTags('Reach')
@ApiBearerAuth()
@Controller('reach')
export class ReachController {
  constructor(private readonly reach: ReachService) {}

  @Get('settings')
  @ApiOperation({ summary: 'My data saver and reminder settings' })
  settings(@CurrentUser() user: AuthUser) {
    return this.reach.settings(user.id);
  }

  @Patch('settings')
  @ApiOperation({ summary: 'Change data saver or reminders' })
  update(@Body() dto: SettingsDto, @CurrentUser() user: AuthUser) {
    return this.reach.update(user.id, dto);
  }

  @Post('sms/phone')
  @HttpCode(HttpStatus.OK)
  @Throttle(STRICT)
  @ApiOperation({
    summary: 'Add a phone for SMS reminders; a code is sent to it',
  })
  phone(@Body() dto: PhoneDto, @CurrentUser() user: AuthUser) {
    return this.reach.startPhone(user.id, dto.phone);
  }

  @Post('sms/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle(STRICT)
  @ApiOperation({ summary: 'Confirm the phone with the code sent to it' })
  verify(@Body() dto: CodeDto, @CurrentUser() user: AuthUser) {
    return this.reach.verifyPhone(user.id, dto.code);
  }

  @Delete('sms/phone')
  @ApiOperation({ summary: 'Remove the SMS phone' })
  removePhone(@CurrentUser() user: AuthUser) {
    return this.reach.removePhone(user.id);
  }

  @Post('telegram/link')
  @HttpCode(HttpStatus.OK)
  @Throttle(STRICT)
  @ApiOperation({
    summary: 'A t.me link that connects my Telegram chat to the bot',
  })
  link(@CurrentUser() user: AuthUser) {
    return this.reach.telegramLink(user.id);
  }

  @Delete('telegram/link')
  @ApiOperation({ summary: 'Disconnect Telegram' })
  unlink(@CurrentUser() user: AuthUser) {
    return this.reach.telegramUnlink(user.id);
  }

  @Post('admin/telegram/webhook')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @Audited('admin.telegram.webhook_registered')
  @ApiOperation({ summary: '[Admin] Point the Telegram bot at this API' })
  registerWebhook() {
    return this.reach.registerWebhook();
  }
}

/** What Telegram and the SMS gateway call. Each checks its own shared secret. */
@ApiTags('Reach')
@Controller()
export class ReachHooksController {
  constructor(
    private readonly bot: TelegramBotService,
    private readonly reach: ReachService,
    private readonly tg: TelegramClient,
    private readonly bridge: ExternalSessionBridge,
    private readonly config: ConfigService,
  ) {}

  @Post('telegram/webhook')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({
    short: { limit: 30, ttl: 1000 },
    long: { limit: 600, ttl: 60_000 },
  })
  @ApiOperation({ summary: 'Telegram bot updates (secret header checked)' })
  async webhook(
    @Headers('x-telegram-bot-api-secret-token') secret: string | undefined,
    @Body() update: TgUpdate,
  ) {
    if (
      !sameSecret(secret, this.config.get<string>('TELEGRAM_WEBHOOK_SECRET'))
    ) {
      throw new ForbiddenException();
    }
    await this.bot.handle(update);
    return { ok: true };
  }

  @Post('telegram/webapp/session')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle(STRICT)
  @ApiOperation({
    summary: 'Sign in to the Telegram mini app with its launch data',
  })
  async webAppSession(
    @Body() dto: InitDataDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tgUser = verifyWebAppInitData(dto.init_data, this.tg.token);
    if (!tgUser) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'TELEGRAM_DATA_INVALID',
        message: 'Open Axumia from the bot again.',
      });
    }
    const user = await this.reach.userForChat(BigInt(tgUser.id));
    this.reach.assertMiniAppUser(user);
    return this.bridge.issue(req, res, user!.id, {
      amr: ['telegram'],
      delivery: 'body',
      method: 'telegram',
    });
  }

  @Post('reach/sms/inbound')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({
    short: { limit: 20, ttl: 1000 },
    long: { limit: 300, ttl: 60_000 },
  })
  @ApiOperation({
    summary: 'A learner texted the SMS number (gateway secret header checked)',
  })
  async smsInbound(
    @Headers('x-axumia-sms-secret') secret: string | undefined,
    @Body() dto: SmsInboundDto,
  ) {
    if (!sameSecret(secret, this.config.get<string>('SMS_INBOUND_SECRET'))) {
      throw new ForbiddenException();
    }
    await this.reach.smsReply(dto.from, dto.text);
    return { ok: true };
  }
}
