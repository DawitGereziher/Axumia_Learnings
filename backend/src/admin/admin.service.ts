import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuditService } from '../identity/audit.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import {
  QUEUE_NOTIFICATIONS,
  QUEUE_TRANSCODING,
  QUEUE_PAYOUTS,
} from '../queue/queue.constants';

@Injectable()
export class AdminService {
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private audit: AuditService,
    @InjectQueue(QUEUE_NOTIFICATIONS) private notificationsQueue: Queue,
    @InjectQueue(QUEUE_TRANSCODING) private transcodingQueue: Queue,
    @InjectQueue(QUEUE_PAYOUTS) private payoutsQueue: Queue,
  ) {}

  // ── Users ─────────────────────────────────────────────────────────────────
  async listUsers(opts: {
    page: number;
    limit: number;
    role?: string;
    search?: string;
  }) {
    const { page, limit, role, search } = opts;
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
        data: { role, token_version: { increment: 1 } },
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

    return await Promise.all(
      profiles.map(async (p) => {
        const kycData = (p.kyc_data as any) || {};

        const docKeys = Array.from(
          new Set(
            [
              kycData.id_front_doc,
              kycData.id_back_doc,
              kycData.selfie_doc,
              kycData.certificate_doc,
              ...(p.kyc_docs || []),
            ].filter(Boolean) as string[],
          ),
        );

        const signedKycDocs = await Promise.all(
          docKeys.map(async (docKey) => {
            if (docKey.startsWith('http://') || docKey.startsWith('https://')) {
              return { key: docKey, url: docKey };
            }
            try {
              const url = await this.storage.getSignedUrl(docKey);
              return { key: docKey, url };
            } catch (err) {
              return { key: docKey, url: null };
            }
          }),
        );

        const docPreviews: Record<string, string | null> = {};
        for (const [field, key] of Object.entries({
          id_front: kycData.id_front_doc,
          id_back: kycData.id_back_doc,
          selfie: kycData.selfie_doc,
          certificate: kycData.certificate_doc,
        })) {
          if (!key) continue;
          if (
            typeof key === 'string' &&
            (key.startsWith('http://') || key.startsWith('https://'))
          ) {
            docPreviews[field] = key;
          } else if (typeof key === 'string') {
            try {
              docPreviews[field] = await this.storage.getSignedUrl(key);
            } catch {
              docPreviews[field] = null;
            }
          }
        }

        return {
          ...p,
          kyc_data: kycData,
          fayda_fan_number: p.fayda_fan_number || kycData.fayda_fan_number,
          tin_number: p.tin_number || kycData.tin_number,
          signedKycDocs,
          docPreviews,
        };
      }),
    );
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

    if (status === 'approved') {
      await this.prisma.user
        .update({
          where: { id: profile.user_id },
          data: { role: 'instructor' },
        })
        .catch(() => {});
    }

    return updated;
  }

  // ── Payouts ───────────────────────────────────────────────────────────────
  async getPendingPayouts() {
    return this.prisma.payout.findMany({
      where: { status: 'pending' },
      include: {
        transaction: {
          select: { amount: true, currency: true, created_at: true },
        },
      },
      orderBy: { created_at: 'asc' },
    });
  }

  async updatePayoutStatus(
    payoutId: string,
    status: 'paid' | 'failed',
    notes?: string,
  ) {
    const payout = await this.prisma.payout.findUnique({
      where: { id: payoutId },
    });
    if (!payout) throw new NotFoundException('Payout not found');

    const data: any = { status };
    if (status === 'paid') data.paid_at = new Date();
    if (notes) data.notes = notes;

    return this.prisma.payout.update({ where: { id: payoutId }, data });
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
        _sum: { amount: true },
        where: { status: 'paid' },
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
        totalRevenue: totalRevenue._sum.amount ?? 0,
        pendingPayouts,
        pendingKycApprovals: pendingKyc,
      },
    };
  }

  // ── BullMQ Queue Monitoring ────────────────────────────────────────────────
  async getQueueStatus() {
    const getCounts = async (q: Queue) => {
      try {
        const counts = await q.getJobCounts(
          'active',
          'completed',
          'failed',
          'delayed',
          'waiting',
        );
        return counts;
      } catch {
        return { active: 0, completed: 0, failed: 0, delayed: 0, waiting: 0 };
      }
    };

    const [notifications, transcoding, payouts] = await Promise.all([
      getCounts(this.notificationsQueue),
      getCounts(this.transcodingQueue),
      getCounts(this.payoutsQueue),
    ]);

    return {
      queues: {
        [QUEUE_NOTIFICATIONS]: notifications,
        [QUEUE_TRANSCODING]: transcoding,
        [QUEUE_PAYOUTS]: payouts,
      },
    };
  }

  async retryFailedJobs(queueName: string) {
    let q: Queue | null = null;
    if (queueName === QUEUE_NOTIFICATIONS) q = this.notificationsQueue;
    if (queueName === QUEUE_TRANSCODING) q = this.transcodingQueue;
    if (queueName === QUEUE_PAYOUTS) q = this.payoutsQueue;

    if (!q) throw new BadRequestException('Invalid queue name');

    const failed = await q.getFailed();
    for (const job of failed) {
      await job.retry();
    }
    return { retried: failed.length };
  }

  // ── Course Management ──────────────────────────────────────────────────────
  async listCourses(opts: {
    page: number;
    limit: number;
    status?: string;
    search?: string;
  }) {
    const { page, limit, status, search } = opts;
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

  async updateCourseStatus(courseId: string, status: string) {
    const valid = ['draft', 'published', 'archived'];
    if (!valid.includes(status))
      throw new BadRequestException('Invalid course status');
    return this.prisma.course.update({
      where: { id: courseId },
      data: { status },
    });
  }

  async deleteCourse(courseId: string) {
    return this.prisma.course.delete({ where: { id: courseId } });
  }

  // ── Financial Ledger & CSV Export ──────────────────────────────────────────
  async listTransactions(opts: {
    page: number;
    limit: number;
    search?: string;
  }) {
    const { page, limit, search } = opts;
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

    const header =
      'ID,TxRef,UserEmail,Amount,PlatformFee,Currency,Status,CreatedAt\n';
    const rows = transactions
      .map(
        (t) =>
          `"${t.id}","${t.provider_tx_ref || ''}","${t.user?.email || ''}",${t.amount},${t.platform_fee},"${t.currency}","${t.status}","${t.created_at.toISOString()}"`,
      )
      .join('\n');

    return header + rows;
  }

  // ── Categories Management ──────────────────────────────────────────────────
  async listCategories() {
    return this.prisma.category.findMany({
      include: { _count: { select: { courses: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async createCategory(dto: { name: string; slug?: string; icon?: string }) {
    const slug =
      dto.slug ||
      dto.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
    return this.prisma.category.create({
      data: { name: dto.name, slug, icon: dto.icon },
    });
  }

  async updateCategory(
    id: string,
    dto: { name?: string; slug?: string; icon?: string },
  ) {
    return this.prisma.category.update({
      where: { id },
      data: dto,
    });
  }

  async deleteCategory(id: string) {
    return this.prisma.category.delete({ where: { id } });
  }

  // ── All Payouts ────────────────────────────────────────────────────────────
  async getAllPayouts() {
    return this.prisma.payout.findMany({
      include: {
        transaction: {
          select: { amount: true, currency: true, created_at: true },
        },
      },
      orderBy: { created_at: 'desc' },
    });
  }
}
