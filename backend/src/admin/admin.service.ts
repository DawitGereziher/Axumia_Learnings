import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import type { Request } from 'express';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';
import { AuditService } from '../identity/audit.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { ModuleRef } from '@nestjs/core';
import { getQueueToken } from '@nestjs/bullmq';
import { Prisma } from '@prisma/client';
import type { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import {
  KycVaultService,
  documentKeys,
} from '../privacy/kyc/kyc-vault.service';
import { PrivacySettings } from '../privacy/privacy.settings';
import { StorageService } from '../storage/storage.service';
import {
  PayoutsService,
  PayoutDecision,
} from '../finance/payouts/payouts.service';
import { SETTLED_TRANSACTION_STATUSES } from '../common/enums';
import { toCsv } from '../common/csv/csv';
import { ALL_QUEUES, QueueName } from '../queue/queue.constants';
import { CoursesService } from '../courses/courses.service';
import type {
  CreateCategoryDto,
  UpdateCategoryDto,
} from './dto/admin-content.dto';

@Injectable()
export class AdminService {
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private audit: AuditService,
    private moduleRef: ModuleRef,
    private payouts: PayoutsService,
    private kycVault: KycVaultService,
    private privacySettings: PrivacySettings,
    private courses: CoursesService,
    @Optional() private inbox?: NotificationsInboxService,
  ) {}

  /** A registered BullMQ queue (QueueModule is global), or null when the name is unknown. */
  private queue(name: string): Queue | null {
    if (!(ALL_QUEUES as readonly string[]).includes(name)) return null;
    try {
      return this.moduleRef.get<Queue>(getQueueToken(name), { strict: false });
    } catch {
      return null;
    }
  }

  // ── Users ─────────────────────────────────────────────────────────────────
  async listUsers(opts: {
    page: number;
    limit: number;
    role?: string;
    search?: string;
  }) {
    const { role, search } = opts;
    const page = Math.max(Math.floor(opts.page) || 1, 1);
    const limit = Math.min(Math.max(Math.floor(opts.limit) || 50, 1), 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (role) where.role = role;
    if (search) {
      where.OR = [
        { email: { contains: search, mode: 'insensitive' } },
        { first_name: { contains: search, mode: 'insensitive' } },
        { last_name: { contains: search, mode: 'insensitive' } },
      ];
    }
    const [data, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        select: {
          id: true,
          email: true,
          first_name: true,
          last_name: true,
          role: true,
          is_email_verified: true,
          status: true,
          admin_areas: true,
          last_login_at: true,
          created_at: true,
          instructorProfile: { select: { kyc_status: true, is_active: true } },
        },
        orderBy: { created_at: 'desc' },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  /** Fields an admin may see about a user; never the password hash or lockout internals. */
  private readonly safeUserSelect = {
    id: true,
    email: true,
    first_name: true,
    last_name: true,
    role: true,
    status: true,
    is_email_verified: true,
    created_at: true,
  } as const;

  /**
   * Change a user's role. Ends every session of that user, so the new role applies at once
   * (the API also reads the role from the database on each request). Admins cannot change their own role.
   */
  /** Email addresses for a set of user ids, for the audit log viewer. */
  async userLabels(ids: Array<string | null>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((i): i is string => !!i))];
    if (unique.length === 0) return new Map();
    const rows = await this.prisma.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, email: true },
    });
    return new Map(rows.map((r) => [r.id, r.email]));
  }

  /** The signed-in admin's own areas, so the console shows only what they can use. */
  async adminMe(actor: AuthUser) {
    const row = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { admin_areas: true },
    });
    const areas = row?.admin_areas ?? [];
    return { areas, full: areas.length === 0 };
  }

  /**
   * Limits another admin to some areas of the console, or gives back every area (empty list).
   * Only full admins can do this (admin-areas.ts), and nobody can limit themselves, so the last
   * full admin can't lock everyone out.
   */
  async setAdminAreas(
    actor: AuthUser,
    userId: string,
    areas: string[],
    req?: Request,
  ) {
    if (actor.id === userId) {
      throw new ForbiddenException('You cannot change your own admin areas');
    }
    const unique = [...new Set(areas)];
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({
        where: { id: userId },
        select: { role: true, admin_areas: true },
      });
      if (!before) throw new NotFoundException('User not found');
      if (before.role !== 'admin') {
        throw new BadRequestException('Only admins have admin areas');
      }
      const updated = await tx.user.update({
        where: { id: userId },
        data: { admin_areas: unique },
        select: { ...this.safeUserSelect, admin_areas: true },
      });
      await this.audit.recordIn(tx, {
        action: 'admin.user.areas_changed',
        actor,
        targetType: 'user',
        targetId: userId,
        metadata: { from: before.admin_areas, to: unique },
        req,
      });
      return updated;
    });
  }

  async updateUserRole(
    actor: AuthUser,
    userId: string,
    role: 'student' | 'instructor' | 'admin',
    req?: Request,
  ) {
    if (actor.id === userId) {
      throw new ForbiddenException('You cannot change your own role');
    }
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({
        where: { id: userId },
        select: { role: true },
      });
      if (!before) throw new NotFoundException('User not found');
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          role,
          token_version: { increment: 1 },
          // Areas only mean something for admins
          ...(role !== 'admin' ? { admin_areas: [] } : {}),
        },
        select: this.safeUserSelect,
      });
      await tx.refreshToken.updateMany({
        where: { user_id: userId, revoked_at: null },
        data: { revoked_at: new Date(), revoked_reason: 'role_changed' },
      });
      if (role === 'instructor') {
        await tx.instructorProfile.upsert({
          where: { user_id: userId },
          update: {},
          create: { user_id: userId, kyc_status: 'submitted', is_active: true },
        });
      }
      await this.audit.recordIn(tx, {
        action: 'admin.user.role_changed',
        actor,
        targetType: 'user',
        targetId: userId,
        metadata: { from: before.role, to: role },
        req,
      });
      return updated;
    });
  }

  /**
   * Suspend or reactivate an account. Suspending ends every session at once; the person cannot sign in
   * until reactivated. Admins cannot suspend themselves.
   */
  async setUserStatus(
    actor: AuthUser,
    userId: string,
    status: 'active' | 'suspended',
    reason: string | undefined,
    req?: Request,
  ) {
    if (actor.id === userId) {
      throw new ForbiddenException('You cannot change your own account status');
    }
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({
        where: { id: userId },
        select: { status: true },
      });
      if (!before) throw new NotFoundException('User not found');
      if (before.status === 'deleted') {
        throw new BadRequestException('This account has been deleted');
      }
      const suspending = status === 'suspended';
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          status,
          ...(suspending ? { token_version: { increment: 1 } } : {}),
        },
        select: this.safeUserSelect,
      });
      if (suspending) {
        await tx.refreshToken.updateMany({
          where: { user_id: userId, revoked_at: null },
          data: { revoked_at: new Date(), revoked_reason: 'suspended' },
        });
      }
      await this.audit.recordIn(tx, {
        action: suspending ? 'admin.user.suspended' : 'admin.user.reactivated',
        actor,
        targetType: 'user',
        targetId: userId,
        metadata: {
          from: before.status,
          to: status,
          ...(reason ? { reason } : {}),
        },
        req,
      });
      return updated;
    });
  }

  async verifyUserEmail(userId: string, isVerified: boolean) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { is_email_verified: isVerified },
      select: this.safeUserSelect,
    });
  }

  // ── KYC ───────────────────────────────────────────────────────────────────
  async getPendingKyc(statusFilter?: string) {
    let whereClause: any = {
      kyc_status: { in: ['submitted', 'pending', 'in_review'] },
    };
    if (statusFilter && statusFilter !== 'all') {
      whereClause = { kyc_status: statusFilter };
    } else if (statusFilter === 'all') {
      whereClause = {};
    }

    const profiles = await this.prisma.instructorProfile.findMany({
      where: whereClause,
      include: {
        user: {
          select: {
            id: true,
            email: true,
            first_name: true,
            last_name: true,
            image: true,
            created_at: true,
          },
        },
      },
      orderBy: { updated_at: 'desc' },
    });

    // The queue shows masked numbers only; the full application is one audited read away.
    const summaries = await this.kycVault.summaries(profiles.map((p) => p.id));
    return profiles.map((p) => ({
      ...p,
      kyc: summaries.get(p.id) ?? null,
    }));
  }

  /**
   * One instructor's full application with short-lived links to the documents. The route
   * requires an admin with MFA and is audited; nothing else returns decrypted KYC data.
   */
  async getKycApplication(profileId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { id: profileId },
      select: {
        id: true,
        user_id: true,
        kyc_status: true,
        kyc_submitted_at: true,
        kyc_reviewed_at: true,
        kyc_reviewed_by: true,
        kyc_rejection_reason: true,
        user: {
          select: { id: true, email: true, first_name: true, last_name: true },
        },
      },
    });
    if (!profile) throw new NotFoundException('Instructor profile not found');
    const application = await this.kycVault.read(profile.id);
    const summary = (await this.kycVault.summaries([profile.id])).get(
      profile.id,
    );

    const sign = async (key?: string | null) => {
      if (!key) return null;
      if (key.startsWith('http://') || key.startsWith('https://')) return key;
      try {
        return await this.storage.getSignedUrl(key);
      } catch {
        return null;
      }
    };
    const documents = application
      ? await Promise.all(
          documentKeys(application).map(async (key) => ({
            key,
            url: await sign(key),
          })),
        )
      : [];
    const previews = application
      ? {
          id_front: await sign(application.id_front_doc),
          id_back: await sign(application.id_back_doc),
          selfie: await sign(application.selfie_doc),
          certificate: await sign(application.certificate_doc),
        }
      : {};
    return {
      ...profile,
      application,
      kyc: summary ?? null,
      documents,
      previews,
    };
  }

  async updateKycStatus(
    profileId: string,
    status: 'approved' | 'rejected',
    notes?: string,
    adminId?: string,
  ) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { id: profileId },
    });
    if (!profile) throw new NotFoundException('Instructor profile not found');

    const data: any = {
      kyc_status: status,
      kyc_reviewed_at: new Date(),
      kyc_reviewed_by: adminId || 'admin',
    };
    if (status === 'approved') {
      data.is_active = true;
      data.kyc_rejection_reason = null;
    }
    if (status === 'rejected') {
      data.is_active = false;
      data.kyc_rejection_reason =
        notes || 'Submitted verification documents did not meet requirements.';
    }

    const updated = await this.prisma.instructorProfile.update({
      where: { id: profileId },
      data,
    });
    // A rejected application is erased after the retention period unless the instructor
    // sends a new one; an approved one is kept while they teach (docs/phases/PHASE_7.md 3.6).
    const purgeAfter =
      status === 'rejected'
        ? new Date(
            Date.now() +
              this.privacySettings.number('RETENTION_KYC_REJECTED_DAYS') *
                86_400_000,
          )
        : null;
    await this.prisma.instructorKyc.updateMany({
      where: { profile_id: profileId },
      data: { purge_after: purgeAfter },
    });

    // Approval makes a student an instructor; an admin who applied keeps the admin role.
    if (status === 'approved') {
      await this.prisma.user.updateMany({
        where: { id: profile.user_id, role: 'student' },
        data: { role: 'instructor' },
      });
    }

    // The applicant learns the decision, with what to fix when it is a rejection (part 13)
    if (status === 'approved') {
      await this.inbox?.notifyEventAndEmail(
        profile.user_id,
        'kyc_approved',
        {},
        '/instructor/courses',
      );
    } else {
      await this.inbox?.notifyEventAndEmail(
        profile.user_id,
        'kyc_rejected',
        { reason: data.kyc_rejection_reason as string },
        '/settings/instructor?tab=kyc',
      );
    }

    return updated;
  }

  /** The same decision, addressed by the applicant's user id (PATCH /users/admin/:userId/kyc). */
  async updateKycStatusForUser(
    userId: string,
    status: 'approved' | 'rejected',
    notes?: string,
    adminId?: string,
  ) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: userId },
      select: { id: true },
    });
    if (!profile) throw new NotFoundException('Instructor profile not found');
    return this.updateKycStatus(profile.id, status, notes, adminId);
  }

  // ── Payouts (all money movement goes through the finance module) ──────────
  getPendingPayouts() {
    return this.payouts.listForAdmin('pending');
  }

  updatePayoutStatus(
    payoutId: string,
    status: PayoutDecision,
    adminUserId: string,
    notes?: string,
  ) {
    return this.payouts.decide(payoutId, status, adminUserId, notes);
  }

  // ── Platform Stats ────────────────────────────────────────────────────────
  async getPlatformStats() {
    const [
      totalUsers,
      totalStudents,
      totalInstructors,
      pendingKyc,
      publishedCourses,
      totalRevenue,
      pendingPayouts,
    ] = await this.prisma.$transaction([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { role: 'student' } }),
      this.prisma.user.count({ where: { role: 'instructor' } }),
      this.prisma.instructorProfile.count({
        where: { kyc_status: 'submitted' },
      }),
      this.prisma.course.count({ where: { status: 'published' } }),
      this.prisma.transaction.aggregate({
        _sum: { amount: true, refunded_amount: true },
        where: { status: { in: [...SETTLED_TRANSACTION_STATUSES] } },
      }),
      this.prisma.payout.count({ where: { status: 'pending' } }),
    ]);

    return {
      users: {
        total: totalUsers,
        students: totalStudents,
        instructors: totalInstructors,
      },
      content: { publishedCourses },
      finance: {
        totalRevenue:
          Number(totalRevenue._sum.amount ?? 0) -
          Number(totalRevenue._sum.refunded_amount ?? 0),
        pendingPayouts,
        pendingKycApprovals: pendingKyc,
      },
    };
  }

  // ── BullMQ Queue Monitoring ────────────────────────────────────────────────
  /** Job counts for every queue in ALL_QUEUES; a queue that cannot be read shows zeros and an error flag. */
  async getQueueStatus() {
    const empty = {
      active: 0,
      completed: 0,
      failed: 0,
      delayed: 0,
      waiting: 0,
    };
    const entries = await Promise.all(
      ALL_QUEUES.map(async (name) => {
        const q = this.queue(name);
        if (!q) return [name, { ...empty, unavailable: true }] as const;
        try {
          const counts = await q.getJobCounts(
            'active',
            'completed',
            'failed',
            'delayed',
            'waiting',
          );
          return [name, { ...empty, ...counts }] as const;
        } catch {
          return [name, { ...empty, unavailable: true }] as const;
        }
      }),
    );
    return {
      queues: Object.fromEntries(entries) as Record<
        QueueName,
        (typeof entries)[number][1]
      >,
    };
  }

  async retryFailedJobs(queueName: string) {
    const q = this.queue(queueName);
    if (!q) {
      throw new BadRequestException(
        `Unknown queue; expected one of: ${ALL_QUEUES.join(', ')}`,
      );
    }
    const failed = await q.getFailed();
    let retried = 0;
    for (const job of failed) {
      try {
        await job.retry();
        retried++;
      } catch {
        // The job was removed or retried meanwhile; go on with the rest.
      }
    }
    return { queue: queueName, retried, failed: failed.length };
  }

  // ── Course Management ──────────────────────────────────────────────────────
  async listCourses(opts: {
    page: number;
    limit: number;
    status?: string;
    search?: string;
  }) {
    const { status, search } = opts;
    const page = Math.max(Math.floor(opts.page) || 1, 1);
    const limit = Math.min(Math.max(Math.floor(opts.limit) || 50, 1), 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (status) where.status = status;
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }
    const [data, total] = await this.prisma.$transaction([
      this.prisma.course.findMany({
        where,
        skip,
        take: limit,
        include: {
          instructor: {
            include: {
              user: {
                select: { first_name: true, last_name: true, email: true },
              },
            },
          },
          category: true,
          _count: { select: { purchases: true, lessons: true } },
        },
        orderBy: { created_at: 'desc' },
      }),
      this.prisma.course.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  /**
   * Publishing goes through the course service, so it gets the same checks, version snapshot
   * and cache invalidation as an instructor's publish. Archiving does too.
   */
  async updateCourseStatus(
    courseId: string,
    status: 'draft' | 'published' | 'archived',
    adminUserId: string,
    reason?: string,
  ) {
    if (status === 'published') {
      const result = await this.courses.publishCourse(courseId, adminUserId);
      return 'course' in result && 'message' in result ? result.course : result;
    }
    const before = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { status: true },
    });
    const changed =
      status === 'archived'
        ? await this.courses.archiveCourse(courseId, adminUserId)
        : await this.courses.unpublishCourse(courseId);
    // The instructor hears about a course an admin took out of the catalogue.
    if (before?.status === 'published') {
      await this.courses.notifyTakenDown(courseId, status, reason);
    }
    return changed;
  }

  /**
   * A course that has buyers or reviews is archived instead of deleted, so purchases,
   * receipts and reviews keep pointing at it. Others are deleted for good.
   */
  async deleteCourse(courseId: string, adminUserId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        _count: { select: { purchases: true, courseReviews: true } },
      },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (course._count.purchases > 0 || course._count.courseReviews > 0) {
      const archived = await this.courses.archiveCourse(courseId, adminUserId);
      return { deleted: false, archived: true, course: archived };
    }
    try {
      await this.prisma.course.delete({ where: { id: courseId } });
    } catch (err) {
      // Something else still refers to it (foreign key): keep it, archived.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2003'
      ) {
        const archived = await this.courses.archiveCourse(
          courseId,
          adminUserId,
        );
        return { deleted: false, archived: true, course: archived };
      }
      throw err;
    }
    await this.courses.invalidateListCache();
    return { deleted: true, archived: false, id: courseId };
  }

  // ── Financial Ledger & CSV Export ──────────────────────────────────────────
  async listTransactions(opts: {
    page: number;
    limit: number;
    search?: string;
  }) {
    const { search } = opts;
    const page = Math.max(Math.floor(opts.page) || 1, 1);
    const limit = Math.min(Math.max(Math.floor(opts.limit) || 50, 1), 100);
    const skip = (page - 1) * limit;
    const where: any = {};
    if (search) {
      where.OR = [
        { provider_tx_ref: { contains: search, mode: 'insensitive' } },
        { user: { email: { contains: search, mode: 'insensitive' } } },
      ];
    }
    const [data, total] = await this.prisma.$transaction([
      this.prisma.transaction.findMany({
        where,
        skip,
        take: limit,
        include: {
          user: { select: { email: true, first_name: true, last_name: true } },
        },
        orderBy: { created_at: 'desc' },
      }),
      this.prisma.transaction.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  async exportTransactionsCsv() {
    const transactions = await this.prisma.transaction.findMany({
      include: {
        user: { select: { email: true, first_name: true, last_name: true } },
      },
      orderBy: { created_at: 'desc' },
    });

    return toCsv(
      [
        'ID',
        'TxRef',
        'UserEmail',
        'Amount',
        'PlatformFee',
        'Currency',
        'Status',
        'CreatedAt',
      ],
      transactions.map((t) => [
        t.id,
        t.provider_tx_ref,
        t.user?.email,
        // Decimal columns as plain numbers with two places
        t.amount?.toFixed(2),
        t.platform_fee?.toFixed(2),
        t.currency,
        t.status,
        t.created_at,
      ]),
    );
  }

  // ── Categories Management ──────────────────────────────────────────────────
  async listCategories() {
    return this.prisma.category.findMany({
      include: { _count: { select: { courses: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async createCategory(dto: CreateCategoryDto) {
    const name = dto.name.trim();
    const slug = dto.slug || slugify(name);
    if (!slug) {
      throw new BadRequestException('Give a slug for this category name');
    }
    return this.prisma.category.create({
      data: { name, slug, icon: dto.icon },
    });
  }

  async updateCategory(id: string, dto: UpdateCategoryDto) {
    const data: { name?: string; slug?: string; icon?: string } = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.slug !== undefined) data.slug = dto.slug;
    if (dto.icon !== undefined) data.icon = dto.icon;
    return this.prisma.category.update({ where: { id }, data });
  }

  async deleteCategory(id: string) {
    return this.prisma.category.delete({ where: { id } });
  }

  // ── All Payouts ────────────────────────────────────────────────────────────
  getAllPayouts() {
    // Destinations are shown masked; the full one is a separate, audited request.
    return this.payouts.listForAdmin();
  }
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}
