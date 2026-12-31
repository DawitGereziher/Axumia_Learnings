import {
  Controller,
  Get,
  Header,
  Patch,
  Post,
  Param,
  Body,
  Query,
  Req,
  ParseUUIDPipe,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuditService } from '../identity/audit.service';
import { Audited } from '../identity/audited.decorator';
import { RequireMfa } from '../identity/identity.decorators';
import {
  AuditLogQueryDto,
  UpdateAdminAreasDto,
  UpdateUserRoleDto,
  UpdateUserStatusDto,
  VerifyUserEmailDto,
} from './dto/admin-users.dto';
import {
  CreateCategoryDto,
  KycDecisionDto,
  UpdateCategoryDto,
  UpdateCourseStatusDto,
} from './dto/admin-content.dto';
import { AdminService } from './admin.service';
import { LegacyPayoutStatusDto } from '../finance/dto/finance.dto';
import { Roles } from '../common/decorators/roles.decorator';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';

@Roles('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly audit: AuditService,
  ) {}

  /** The signed-in admin's areas (empty: every area). */
  @Get('me')
  me(@CurrentUser() actor: AuthUser) {
    return this.adminService.adminMe(actor);
  }

  // ── Users ─────────────────────────────────────────────────────────────────
  @Get('users')
  listUsers(
    @Query('page') page = 1,
    @Query('limit') limit = 50,
    @Query('role') role?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.listUsers({
      page: +page,
      limit: +limit,
      role,
      search,
    });
  }

  @Patch('users/:id/role')
  updateUserRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateUserRoleDto,
    @CurrentUser() actor: AuthUser,
    @Req() req: Request,
  ) {
    return this.adminService.updateUserRole(actor, id, body.role, req);
  }

  /** Limit another admin to some areas of the console; an empty list gives every area. */
  @Patch('users/:id/admin-areas')
  setAdminAreas(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateAdminAreasDto,
    @CurrentUser() actor: AuthUser,
    @Req() req: Request,
  ) {
    return this.adminService.setAdminAreas(actor, id, body.areas, req);
  }

  /** Suspend or reactivate an account. Suspension signs the person out everywhere at once. */
  @Patch('users/:id/status')
  setUserStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateUserStatusDto,
    @CurrentUser() actor: AuthUser,
    @Req() req: Request,
  ) {
    return this.adminService.setUserStatus(
      actor,
      id,
      body.status,
      body.reason,
      req,
    );
  }

  @Patch('users/:id/verify-email')
  @Audited('admin.user.email_verification_set', {
    targetType: 'user',
    targetParam: 'id',
    bodyFields: ['is_email_verified'],
  })
  verifyUserEmail(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VerifyUserEmailDto,
  ) {
    return this.adminService.verifyUserEmail(
      id,
      body.is_email_verified ?? true,
    );
  }

  // ── Audit log ─────────────────────────────────────────────────────────────
  /** Security and admin events, newest first. Page with the returned nextCursor. */
  @Get('audit-logs')
  async listAuditLogs(@Query() q: AuditLogQueryDto) {
    const page = await this.audit.list(q);
    const actors = await this.adminService.userLabels(
      page.items.map((i) => i.actor_id),
    );
    return {
      ...page,
      items: page.items.map((i) => ({
        ...i,
        actor_email: i.actor_id ? (actors.get(i.actor_id) ?? null) : null,
      })),
    };
  }

  // ── KYC ───────────────────────────────────────────────────────────────────
  @Get('kyc/pending')
  pendingKyc(@Query('status') status?: string) {
    return this.adminService.getPendingKyc(status);
  }

  @Get('kyc/all')
  allKyc(@Query('status') status?: string) {
    return this.adminService.getPendingKyc(status || 'all');
  }

  @Get('kyc/:profileId/application')
  @RequireMfa()
  @Audited('admin.kyc.viewed', {
    targetType: 'instructor_profile',
    targetParam: 'profileId',
  })
  kycApplication(@Param('profileId') profileId: string) {
    return this.adminService.getKycApplication(profileId);
  }

  @Patch('kyc/:profileId')
  @Audited('admin.kyc.decided', {
    targetType: 'instructor_profile',
    targetParam: 'profileId',
    bodyFields: ['status'],
  })
  updateKyc(
    @Param('profileId') profileId: string,
    @Body() body: KycDecisionDto,
    @CurrentUser() adminUser: AuthUser,
  ) {
    return this.adminService.updateKycStatus(
      profileId,
      body.status,
      body.notes,
      adminUser?.id,
    );
  }

  // ── Payouts ───────────────────────────────────────────────────────────────
  // ── Courses Management ───────────────────────────────────────────────────
  @Get('courses')
  listCourses(
    @Query('page') page = 1,
    @Query('limit') limit = 50,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.listCourses({
      page: +page,
      limit: +limit,
      status,
      search,
    });
  }

  @Patch('courses/:id/status')
  @Audited('admin.course.status_changed', {
    targetType: 'course',
    targetParam: 'id',
    bodyFields: ['status', 'reason'],
  })
  updateCourseStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCourseStatusDto,
    @CurrentUser() adminUser: AuthUser,
  ) {
    return this.adminService.updateCourseStatus(
      id,
      body.status,
      adminUser.id,
      body.reason,
    );
  }

  @Post('courses/:id/delete')
  @Audited('admin.course.deleted', { targetType: 'course', targetParam: 'id' })
  deleteCourse(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() adminUser: AuthUser,
  ) {
    return this.adminService.deleteCourse(id, adminUser.id);
  }

  // ── Financial Ledger & CSV Export ──────────────────────────────────────────
  @Get('transactions')
  listTransactions(
    @Query('page') page = 1,
    @Query('limit') limit = 50,
    @Query('search') search?: string,
  ) {
    return this.adminService.listTransactions({
      page: +page,
      limit: +limit,
      search,
    });
  }

  @Get('transactions/export-csv')
  @Audited('admin.transactions.exported')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="axumia-transactions.csv"',
  )
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async exportTransactionsCsv() {
    return this.adminService.exportTransactionsCsv();
  }

  // ── Categories Management ──────────────────────────────────────────────────
  @Get('categories')
  listCategories() {
    return this.adminService.listCategories();
  }

  @Post('categories')
  @Audited('admin.category.created', {
    targetType: 'category',
    bodyFields: ['name', 'slug'],
  })
  createCategory(@Body() body: CreateCategoryDto) {
    return this.adminService.createCategory(body);
  }

  @Patch('categories/:id')
  @Audited('admin.category.updated', {
    targetType: 'category',
    targetParam: 'id',
    bodyFields: ['name', 'slug'],
  })
  updateCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCategoryDto,
  ) {
    return this.adminService.updateCategory(id, body);
  }

  @Post('categories/:id/delete')
  @Audited('admin.category.deleted', {
    targetType: 'category',
    targetParam: 'id',
  })
  deleteCategory(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.deleteCategory(id);
  }

  // ── Payouts ───────────────────────────────────────────────────────────────
  @Get('payouts/all')
  getAllPayouts() {
    return this.adminService.getAllPayouts();
  }

  @Get('payouts/pending')
  pendingPayouts() {
    return this.adminService.getPendingPayouts();
  }

  @Patch('payouts/:id')
  @Audited('admin.payout.status_changed', {
    targetType: 'payout',
    targetParam: 'id',
    bodyFields: ['status'],
  })
  updatePayout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: LegacyPayoutStatusDto,
    @CurrentUser() adminUser: AuthUser,
  ) {
    return this.adminService.updatePayoutStatus(
      id,
      body.status,
      adminUser.id,
      body.notes,
    );
  }

  // ── Stats ─────────────────────────────────────────────────────────────────
  @Get('stats')
  getStats() {
    return this.adminService.getPlatformStats();
  }

  // ── Queue Monitoring ──────────────────────────────────────────────────────
  @Get('queues/status')
  getQueueStatus() {
    return this.adminService.getQueueStatus();
  }

  @Post('queues/:queueName/retry-failed')
  @Audited('admin.queue.retried', {
    targetType: 'queue',
    targetParam: 'queueName',
  })
  retryFailedJobs(@Param('queueName') queueName: string) {
    // Every queue in ALL_QUEUES (src/queue/queue.constants.ts); others answer 400.
    return this.adminService.retryFailedJobs(queueName);
  }
}
