import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Throttle } from '@nestjs/throttler';
import {
  EVIDENCE_MAX_BYTES,
  HelpDisputesService,
} from './help-disputes.service';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
} from '@nestjs/swagger';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';
import { HelpRequestsService } from './help-requests.service';
import { CreateHelpRequestDto } from './dto/create-help-request.dto';
import { CreateBidDto } from './dto/create-bid.dto';
import {
  SetMeetingLinkDto,
  UpdateSessionDto,
  CompleteSessionDto,
  ConfirmSessionDto,
  ResolveSessionDto,
  DisputeResponseDto,
  DisputeEvidenceDto,
} from './dto/session-actions.dto';
import { Audited } from '../identity/audited.decorator';

import { Public, RequireVerifiedEmail } from '../identity/identity.decorators';
import { RequireParticipation } from '../privacy/age/participation.guard';

@ApiTags('Help Requests')
@ApiBearerAuth()
@Controller('help-requests')
export class HelpRequestsController {
  constructor(
    private readonly helpRequests: HelpRequestsService,
    private readonly disputes: HelpDisputesService,
  ) {}

  // ── Public browse ───────────────────────────────────────────────────────────

  @Public()
  @Get()
  @ApiOperation({ summary: 'Browse open help requests (public)' })
  @ApiQuery({ name: 'subject', required: false })
  @ApiQuery({
    name: 'q',
    required: false,
    description: 'Words in the title or description',
  })
  @ApiQuery({ name: 'min_budget', required: false })
  @ApiQuery({ name: 'max_budget', required: false })
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: ['newest', 'deadline', 'budget'],
  })
  listOpen(
    @Query('subject') subject?: string,
    @Query('q') q?: string,
    @Query('min_budget') minBudget?: string,
    @Query('max_budget') maxBudget?: string,
    @Query('sort') sort?: string,
  ) {
    const num = (v?: string) => {
      const n = Number(v);
      return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0
        ? n
        : undefined;
    };
    return this.helpRequests.listOpenRequests(subject, {
      q,
      minBudget: num(minBudget),
      maxBudget: num(maxBudget),
      sort: sort === 'deadline' || sort === 'budget' ? sort : 'newest',
    });
  }

  @Get('admin/all')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: '[Admin] List all help requests' })
  adminListAll() {
    return this.helpRequests.adminListAll();
  }

  @Post('admin/sessions/:id/resolve')
  @Audited('admin.help_session.resolved', {
    targetType: 'help_session',
    targetParam: 'id',
  })
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '[Admin] Resolve a disputed help session: release to the helper or refund the student',
  })
  resolveSession(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Body() body: ResolveSessionDto,
  ) {
    return this.helpRequests.resolveSession(
      id,
      admin.id,
      body.outcome,
      body.note,
    );
  }

  // ── Student ─────────────────────────────────────────────────────────────────

  @Post()
  @RequireParticipation()
  @RequireVerifiedEmail()
  @UseGuards(DAuthGuard, RolesGuard)
  @ApiOperation({ summary: '[Student] Post a new help request' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateHelpRequestDto) {
    return this.helpRequests.createRequest(user.id, dto);
  }

  @Get('mine')
  @UseGuards(DAuthGuard, RolesGuard)
  @ApiOperation({ summary: '[Student] My posted help requests' })
  myRequests(@CurrentUser() user: AuthUser) {
    return this.helpRequests.getMyRequests(user.id);
  }

  @Patch('bids/:bidId/accept')
  @RequireParticipation()
  @UseGuards(DAuthGuard, RolesGuard)
  @ApiOperation({
    summary: '[Student] Accept a bid — creates session & triggers payment',
  })
  acceptBid(@Param('bidId') bidId: string, @CurrentUser() user: AuthUser) {
    return this.helpRequests.acceptBid(user.id, bidId);
  }

  @Delete(':id')
  @UseGuards(DAuthGuard, RolesGuard)
  @ApiOperation({ summary: '[Student] Cancel an open request' })
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.helpRequests.cancelRequest(user.id, id);
  }

  // ── Instructor / Helper ─────────────────────────────────────────────────────

  @Get('bids/mine')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] My submitted bids' })
  myBids(@CurrentUser() user: AuthUser) {
    return this.helpRequests.getMyBids(user.id);
  }

  @Post(':id/bids')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] Submit a bid on a help request' })
  submitBid(
    @Param('id') requestId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateBidDto,
  ) {
    return this.helpRequests.submitBid(user.id, requestId, dto);
  }

  @Delete('bids/:bidId/withdraw')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '[Instructor] Withdraw a pending bid' })
  withdrawBid(@Param('bidId') bidId: string, @CurrentUser() user: AuthUser) {
    return this.helpRequests.withdrawBid(user.id, bidId);
  }

  @Patch('sessions/:id/link')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Helper] Set meeting link for a help session' })
  setLink(
    @Param('id') sessionId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: SetMeetingLinkDto,
  ) {
    return this.helpRequests.setMeetingLink(
      user.id,
      sessionId,
      body.meetingLink,
    );
  }

  @Patch('sessions/:id')
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: '[Helper] Update help session details' })
  updateSession(
    @Param('id') sessionId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: UpdateSessionDto,
  ) {
    return this.helpRequests.updateSession(user.id, sessionId, body);
  }

  @Patch('sessions/:id/complete')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary:
      '[Helper] Step 1 — Report session complete with actual hours (moves to helper_completed)',
  })
  markComplete(
    @Param('id') sessionId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: CompleteSessionDto,
  ) {
    return this.helpRequests.markHelperCompleted(
      user.id,
      sessionId,
      body.actualHours,
    );
  }

  @Patch('sessions/:id/confirm')
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: '[Student] Step 2 — Confirm or dispute session completion',
  })
  confirmCompletion(
    @Param('id') sessionId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: ConfirmSessionDto,
  ) {
    return this.helpRequests.confirmCompletion(
      user.id,
      sessionId,
      body.confirmed,
      body.reason,
    );
  }

  // ── Disputes: both sides and evidence (part 25) ──────────────────────────────

  @Get('sessions/:id/dispute')
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      "A disputed session: the reason, the helper's answer, the evidence and the decision",
  })
  getDispute(
    @Param('id', ParseUUIDPipe) sessionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.disputes.view(sessionId, user);
  }

  @Patch('sessions/:id/dispute/response')
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: '[Helper] Give your side of a disputed session' })
  respondToDispute(
    @Param('id', ParseUUIDPipe) sessionId: string,
    @Body() body: DisputeResponseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.disputes.respond(sessionId, user, body.text);
  }

  @Post('sessions/:id/dispute/evidence')
  @UseGuards(DAuthGuard)
  @Throttle({
    short: { limit: 3, ttl: 1000 },
    long: { limit: 20, ttl: 60_000 },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: EVIDENCE_MAX_BYTES, files: 1 },
    }),
  )
  @ApiOperation({
    summary:
      'Add a picture or PDF to a disputed session (student or helper, up to 10 MB)',
  })
  addDisputeEvidence(
    @Param('id', ParseUUIDPipe) sessionId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: DisputeEvidenceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.disputes.addEvidence(sessionId, user, file, body.note);
  }

  // ── Detail (must be last to avoid route collisions) ─────────────────────────

  @Get(':id')
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: 'Get a single help request with bids' })
  getOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.helpRequests.getRequest(id, user);
  }
}
