import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  IsISO8601,
} from 'class-validator';
import { Type } from 'class-transformer';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RequireVerifiedEmail } from '../identity/identity.decorators';
import { RequireParticipation } from '../privacy/age/participation.guard';
import { MessagingService } from './messaging.service';
import {
  CONTEXT_TYPES,
  MESSAGE_MAX_LENGTH,
  MESSAGE_REPORT_REASONS,
  type ContextType,
} from './messaging.constants';

class StartConversationDto {
  @IsIn(CONTEXT_TYPES) context_type!: ContextType;
  @IsUUID() context_id!: string;
  /** Needed when the context has more than one person you could message */
  @IsOptional() @IsUUID() recipient_id?: string;
}

class SendMessageDto {
  @IsString() @MaxLength(MESSAGE_MAX_LENGTH) body!: string;
}

class ReportMessageDto {
  @IsIn(MESSAGE_REPORT_REASONS)
  reason!: (typeof MESSAGE_REPORT_REASONS)[number];
  @IsOptional() @IsString() @MaxLength(1000) details?: string;
}

class DecideReportDto {
  @IsIn(['remove', 'dismiss']) action!: 'remove' | 'dismiss';
}

class ListQuery {
  @IsOptional() @Type(() => Number) page?: number;
}

class ThreadQuery {
  @IsOptional() @IsISO8601() before?: string;
}

/** Private messages between two people about a course, booking or help request (part 26). */
@ApiTags('Messages')
@ApiBearerAuth()
@UseGuards(DAuthGuard)
@Controller('messages')
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get('conversations')
  @ApiOperation({ summary: 'My conversations, most recent first, 30 a page' })
  list(@CurrentUser() user: AuthUser, @Query() q: ListQuery) {
    return this.messaging.list(user.id, q.page);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'How many messages wait for me' })
  unread(@CurrentUser() user: AuthUser) {
    return this.messaging.unreadCount(user.id);
  }

  @Post('conversations')
  @RequireVerifiedEmail()
  @RequireParticipation()
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 30, ttl: 60_000 },
  })
  @ApiOperation({
    summary:
      'Open the conversation about a course, booking or help request, starting it if new',
  })
  start(@CurrentUser() user: AuthUser, @Body() dto: StartConversationDto) {
    return this.messaging.start(
      user,
      dto.context_type,
      dto.context_id,
      dto.recipient_id,
    );
  }

  @Get('conversations/:id')
  @ApiOperation({
    summary:
      'One conversation with a page of messages, oldest first; pass before to go back',
  })
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ThreadQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.messaging.get(user.id, id, q.before);
  }

  @Post('conversations/:id/messages')
  @RequireVerifiedEmail()
  @RequireParticipation()
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 30, ttl: 60_000 },
  })
  @ApiOperation({ summary: 'Send a message (up to 4000 characters)' })
  send(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendMessageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.messaging.send(user.id, id, dto.body);
  }

  @Post('conversations/:id/read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark a conversation read' })
  read(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.messaging.markRead(user.id, id);
  }

  @Delete(':messageId')
  @ApiOperation({ summary: 'Remove a message you sent' })
  remove(
    @Param('messageId', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.messaging.remove(user.id, id);
  }

  @Post(':messageId/report')
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 30, ttl: 60_000 },
  })
  @ApiOperation({ summary: 'Report a message to support' })
  report(
    @Param('messageId', ParseUUIDPipe) id: string,
    @Body() dto: ReportMessageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.messaging.report(user.id, id, dto.reason, dto.details);
  }

  @Get('blocks/mine')
  @ApiOperation({ summary: 'People I have blocked' })
  blocks(@CurrentUser() user: AuthUser) {
    return this.messaging.blocks(user.id);
  }

  @Post('blocks/:userId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Stop someone from messaging you' })
  block(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.messaging.block(user.id, userId);
  }

  @Delete('blocks/:userId')
  @ApiOperation({ summary: 'Let someone message you again' })
  unblock(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.messaging.unblock(user.id, userId);
  }

  // ── Support ──────────────────────────────────────────────────────────────────

  @Get('admin/reports')
  @Roles('admin')
  @ApiOperation({
    summary:
      '[Admin] Reported messages waiting for a decision, with the messages around each',
  })
  reports() {
    return this.messaging.pendingReports();
  }

  @Post('admin/reports/:id/decision')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '[Admin] Remove the reported message, or dismiss the report',
  })
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideReportDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.messaging.decideReport(user.id, id, dto.action);
  }
}
