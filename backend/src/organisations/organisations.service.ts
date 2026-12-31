import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';
import { JOB_EMAIL, QUEUE_NOTIFICATIONS } from '../queue/queue.constants';
import { frontendUrl } from '../config/frontend-url';
import { toCsv } from '../common/csv/csv';

export type OrgRole = 'owner' | 'admin' | 'member';
type Viewer = { id: string; role: string };

export const INVITE_DAYS = 14;
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const esc = (v: string) =>
  v.replace(/[<>&"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Who may change what: owners everything, admins everything but owners, members nothing. */
export function mayManage(actor: OrgRole | null, target?: OrgRole): boolean {
  if (actor === 'owner') return true;
  if (actor === 'admin') return target !== 'owner';
  return false;
}

/**
 * Organisations (platform checklist part 33). A platform admin sets one up with seats and the
 * courses it may hand out, and invites its first owner. Owners and admins invite people by
 * email, hand out courses and see each member's progress. People join only by accepting an
 * invite sent to their own email address, which tells them what the organisation will see.
 */
@Injectable()
export class OrganisationsService {
  private readonly logger = new Logger(OrganisationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @InjectQueue(QUEUE_NOTIFICATIONS) private readonly emails: Queue,
    @Optional() private readonly inbox?: NotificationsInboxService,
  ) {}

  // ── Access ───────────────────────────────────────────────────────────────────

  private async roleIn(orgId: string, userId: string): Promise<OrgRole | null> {
    const m = await this.prisma.orgMember.findUnique({
      where: { org_id_user_id: { org_id: orgId, user_id: userId } },
      select: { role: true },
    });
    return (m?.role as OrgRole) ?? null;
  }

  /** The organisation, if the viewer manages it (or is a platform admin). */
  private async managed(orgId: string, viewer: Viewer) {
    const org = await this.prisma.organisation.findUnique({
      where: { id: orgId },
    });
    if (!org) throw new NotFoundException('Organisation not found');
    const role =
      viewer.role === 'admin' ? 'owner' : await this.roleIn(orgId, viewer.id);
    if (!mayManage(role)) throw new NotFoundException('Organisation not found');
    if (org.status !== 'active' && viewer.role !== 'admin') {
      throw new ForbiddenException(
        'This organisation is suspended. Contact Axumia support.',
      );
    }
    return { org, role: role as OrgRole };
  }

  private async seatsUsed(orgId: string) {
    const [members, invites] = await Promise.all([
      this.prisma.orgMember.count({ where: { org_id: orgId } }),
      this.prisma.orgInvite.count({
        where: {
          org_id: orgId,
          accepted_at: null,
          revoked_at: null,
          expires_at: { gt: new Date() },
        },
      }),
    ]);
    return { members, invites, used: members + invites };
  }

  // ── Platform admin ───────────────────────────────────────────────────────────

  async create(
    adminId: string,
    dto: { name: string; seat_limit: number; owner_email: string },
  ) {
    const org = await this.prisma.organisation.create({
      data: {
        name: dto.name.trim(),
        seat_limit: dto.seat_limit,
        created_by: adminId,
      },
    });
    await this.invite(
      org.id,
      { id: adminId, role: 'admin' },
      [dto.owner_email],
      'owner',
    );
    return org;
  }

  async update(
    orgId: string,
    dto: {
      seat_limit?: number;
      status?: 'active' | 'suspended';
      name?: string;
      kind?: 'company' | 'school';
    },
  ) {
    const org = await this.prisma.organisation.findUnique({
      where: { id: orgId },
    });
    if (!org) throw new NotFoundException('Organisation not found');
    if (dto.seat_limit !== undefined) {
      const { members } = await this.seatsUsed(orgId);
      if (dto.seat_limit < members) {
        throw new BadRequestException(
          `The organisation already has ${members} members`,
        );
      }
    }
    return this.prisma.organisation.update({
      where: { id: orgId },
      data: {
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.seat_limit !== undefined ? { seat_limit: dto.seat_limit } : {}),
        ...(dto.status ? { status: dto.status } : {}),
        ...(dto.kind ? { kind: dto.kind } : {}),
      },
    });
  }

  async listAll() {
    const orgs = await this.prisma.organisation.findMany({
      orderBy: { created_at: 'desc' },
      take: 200,
      include: { _count: { select: { members: true, courses: true } } },
    });
    return orgs.map((o) => ({
      id: o.id,
      name: o.name,
      status: o.status,
      kind: o.kind,
      seat_limit: o.seat_limit,
      members: o._count.members,
      courses: o._count.courses,
      created_at: o.created_at,
    }));
  }

  async addCourse(adminId: string, orgId: string, courseId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { status: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (course.status !== 'published')
      throw new BadRequestException('Only a published course can be added');
    await this.prisma.orgCourse.upsert({
      where: { org_id_course_id: { org_id: orgId, course_id: courseId } },
      create: { org_id: orgId, course_id: courseId, added_by: adminId },
      update: {},
    });
    return { added: true };
  }

  /** Takes a course away from the organisation, and the access it gave for it. */
  async removeCourse(orgId: string, courseId: string) {
    const rows = await this.prisma.orgEnrollment.findMany({
      where: { org_id: orgId, course_id: courseId },
    });
    let revoked = 0;
    for (const r of rows)
      revoked += (await this.revokeEnrollment(orgId, r.user_id, courseId))
        ? 1
        : 0;
    await this.prisma.orgCourse.deleteMany({
      where: { org_id: orgId, course_id: courseId },
    });
    return { removed: true, access_revoked: revoked };
  }

  // ── Organisation owners and admins ───────────────────────────────────────────

  async mine(userId: string) {
    const rows = await this.prisma.orgMember.findMany({
      where: { user_id: userId },
      include: { org: { select: { id: true, name: true, status: true } } },
    });
    return rows.map((r) => ({
      id: r.org.id,
      name: r.org.name,
      status: r.org.status,
      role: r.role,
    }));
  }

  async overview(orgId: string, viewer: Viewer) {
    const { org, role } = await this.managed(orgId, viewer);
    const seats = await this.seatsUsed(orgId);
    const courses = await this.prisma.orgCourse.findMany({
      where: { org_id: orgId },
    });
    const details = await this.prisma.course.findMany({
      where: { id: { in: courses.map((c) => c.course_id) } },
      select: { id: true, title: true, slug: true, thumbnail: true },
    });
    const counts = await this.prisma.orgEnrollment.groupBy({
      by: ['course_id'],
      where: { org_id: orgId },
      _count: { _all: true },
    });
    return {
      id: org.id,
      name: org.name,
      status: org.status,
      kind: org.kind,
      your_role: role,
      seats: { limit: org.seat_limit, ...seats },
      courses: details.map((c) => ({
        ...c,
        assigned: counts.find((x) => x.course_id === c.id)?._count._all ?? 0,
      })),
    };
  }

  async members(orgId: string, viewer: Viewer) {
    await this.managed(orgId, viewer);
    const [members, invites] = await Promise.all([
      this.prisma.orgMember.findMany({
        where: { org_id: orgId },
        orderBy: { joined_at: 'asc' },
      }),
      this.prisma.orgInvite.findMany({
        where: {
          org_id: orgId,
          accepted_at: null,
          revoked_at: null,
          expires_at: { gt: new Date() },
        },
        orderBy: { created_at: 'desc' },
        select: {
          id: true,
          email: true,
          role: true,
          expires_at: true,
          created_at: true,
        },
      }),
    ]);
    const users = await this.prisma.user.findMany({
      where: { id: { in: members.map((m) => m.user_id) } },
      select: {
        id: true,
        first_name: true,
        last_name: true,
        email: true,
        image: true,
      },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return {
      members: members.map((m) => ({
        user: byId.get(m.user_id) ?? { id: m.user_id },
        role: m.role,
        joined_at: m.joined_at,
      })),
      invites,
    };
  }

  async invite(orgId: string, viewer: Viewer, emails: string[], role: OrgRole) {
    const { org, role: mine } = await this.managed(orgId, viewer);
    if (!mayManage(mine, role))
      throw new ForbiddenException('Only an owner can invite another owner');
    const clean = [
      ...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean)),
    ];
    if (!clean.length)
      throw new BadRequestException('Add at least one email address');
    if (clean.length > 100)
      throw new BadRequestException('Invite up to 100 people at a time');
    const seats = await this.seatsUsed(orgId);
    if (seats.used + clean.length > org.seat_limit) {
      throw new BadRequestException(
        `Not enough seats: ${org.seat_limit - seats.used} left. Ask Axumia support for more.`,
      );
    }
    const inviter = await this.prisma.user.findUnique({
      where: { id: viewer.id },
      select: { first_name: true },
    });
    const base = frontendUrl(this.config.get<string>('FRONTEND_URL'));
    const expires = new Date(Date.now() + INVITE_DAYS * 86_400_000);
    const sent: string[] = [];
    const skipped: string[] = [];
    for (const email of clean) {
      const existingUser = await this.prisma.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { id: true },
      });
      const already = existingUser
        ? await this.roleIn(orgId, existingUser.id)
        : null;
      if (already) {
        skipped.push(email);
        continue;
      }
      // A new invite replaces an older one to the same address
      await this.prisma.orgInvite.updateMany({
        where: { org_id: orgId, email, accepted_at: null, revoked_at: null },
        data: { revoked_at: new Date() },
      });
      const token = randomBytes(32).toString('base64url');
      await this.prisma.orgInvite.create({
        data: {
          org_id: orgId,
          email,
          role,
          token_hash: sha256(token),
          invited_by: viewer.id,
          expires_at: expires,
        },
      });
      const link = `${base}/organisations/invite?token=${encodeURIComponent(token)}`;
      const who = esc(inviter?.first_name || 'Someone');
      const name = esc(org.name);
      try {
        await this.emails.add(JOB_EMAIL, {
          to: email,
          subject: `${org.name} invited you to learn on Axumia Learnings`,
          html:
            `<p>${who} invited you to join ${name} on Axumia Learnings, an online learning platform.</p>` +
            `<p>If you join, ${name} can give you courses and can see your progress in them: which lessons you finished, your quiz results and when you were last active. They can't see your messages or anything you buy yourself.</p>` +
            `<p><a href="${link}">See the invitation</a></p>` +
            `<p>The link works for ${INVITE_DAYS} days. If you weren't expecting this, you can ignore it.</p>`,
        });
        sent.push(email);
      } catch (err) {
        this.logger.warn(
          `Could not queue an organisation invite: ${(err as Error).message}`,
        );
        skipped.push(email);
      }
    }
    return { invited: sent, already_members: skipped };
  }

  async cancelInvite(orgId: string, viewer: Viewer, inviteId: string) {
    await this.managed(orgId, viewer);
    const done = await this.prisma.orgInvite.updateMany({
      where: {
        id: inviteId,
        org_id: orgId,
        accepted_at: null,
        revoked_at: null,
      },
      data: { revoked_at: new Date() },
    });
    if (!done.count) throw new NotFoundException('Invite not found');
    return { cancelled: true };
  }

  async setRole(orgId: string, viewer: Viewer, userId: string, role: OrgRole) {
    const { role: mine } = await this.managed(orgId, viewer);
    const current = await this.roleIn(orgId, userId);
    if (!current) throw new NotFoundException('Member not found');
    if (!mayManage(mine, current) || !mayManage(mine, role)) {
      throw new ForbiddenException('Only an owner can change an owner');
    }
    if (current === 'owner' && role !== 'owner')
      await this.assertAnotherOwner(orgId, userId);
    await this.prisma.orgMember.update({
      where: { org_id_user_id: { org_id: orgId, user_id: userId } },
      data: { role },
    });
    return { role };
  }

  private async assertAnotherOwner(orgId: string, leavingUserId: string) {
    const owners = await this.prisma.orgMember.count({
      where: { org_id: orgId, role: 'owner', user_id: { not: leavingUserId } },
    });
    if (!owners)
      throw new BadRequestException('An organisation needs at least one owner');
  }

  async removeMember(orgId: string, viewer: Viewer, userId: string) {
    const { role: mine } = await this.managed(orgId, viewer);
    const current = await this.roleIn(orgId, userId);
    if (!current) throw new NotFoundException('Member not found');
    if (!mayManage(mine, current))
      throw new ForbiddenException('Only an owner can remove an owner');
    if (current === 'owner') await this.assertAnotherOwner(orgId, userId);
    return this.dropMember(orgId, userId);
  }

  /** A member leaves on their own. */
  async leave(orgId: string, userId: string) {
    const current = await this.roleIn(orgId, userId);
    if (!current) throw new NotFoundException('Organisation not found');
    if (current === 'owner') await this.assertAnotherOwner(orgId, userId);
    return this.dropMember(orgId, userId);
  }

  private async dropMember(orgId: string, userId: string) {
    const rows = await this.prisma.orgEnrollment.findMany({
      where: { org_id: orgId, user_id: userId },
    });
    let revoked = 0;
    for (const r of rows)
      revoked += (await this.revokeEnrollment(orgId, userId, r.course_id))
        ? 1
        : 0;
    await this.prisma.orgMember.deleteMany({
      where: { org_id: orgId, user_id: userId },
    });
    return { removed: true, access_revoked: revoked };
  }

  // ── Courses for members ──────────────────────────────────────────────────────

  async assign(
    orgId: string,
    viewer: Viewer,
    courseId: string,
    userIds: string[],
  ) {
    const { org } = await this.managed(orgId, viewer);
    const licensed = await this.prisma.orgCourse.findUnique({
      where: { org_id_course_id: { org_id: orgId, course_id: courseId } },
    });
    if (!licensed)
      throw new BadRequestException(
        'This course is not part of the organisation',
      );
    const ids = [...new Set(userIds)].slice(0, 500);
    const members = await this.prisma.orgMember.findMany({
      where: { org_id: orgId, user_id: { in: ids } },
      select: { user_id: true },
    });
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { title: true, slug: true },
    });
    let granted = 0;
    let had = 0;
    for (const { user_id } of members) {
      const result = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.coursePurchase.findUnique({
          where: { user_id_course_id: { user_id, course_id: courseId } },
        });
        if (existing && !existing.access_revoked_at) {
          const ours = await tx.orgEnrollment.findUnique({
            where: {
              org_id_user_id_course_id: {
                org_id: orgId,
                user_id,
                course_id: courseId,
              },
            },
          });
          return ours ? 'had' : 'own';
        }
        const purchase = existing
          ? await tx.coursePurchase.update({
              where: { id: existing.id },
              data: { access_revoked_at: null },
            })
          : await tx.coursePurchase.create({
              data: { user_id, course_id: courseId, amount_paid: 0 },
            });
        await tx.orgEnrollment.upsert({
          where: {
            org_id_user_id_course_id: {
              org_id: orgId,
              user_id,
              course_id: courseId,
            },
          },
          create: {
            org_id: orgId,
            user_id,
            course_id: courseId,
            purchase_id: purchase.id,
            assigned_by: viewer.id,
          },
          update: { purchase_id: purchase.id, assigned_by: viewer.id },
        });
        return 'granted';
      });
      if (result === 'granted') {
        granted++;
        await this.inbox
          ?.notifyEvent(
            user_id,
            'org_course_assigned',
            { org: org.name, course: course?.title ?? '' },
            `/courses/${course?.slug ?? courseId}`,
          )
          .catch(() => undefined);
      } else had++;
    }
    return {
      assigned: granted,
      already_had_access: had,
      not_members: ids.length - members.length,
    };
  }

  async unassign(
    orgId: string,
    viewer: Viewer,
    courseId: string,
    userId: string,
  ) {
    await this.managed(orgId, viewer);
    const revoked = await this.revokeEnrollment(orgId, userId, courseId);
    return { revoked };
  }

  /**
   * Ends access this organisation gave, unless another organisation or an LMS licence still
   * gives the same course. Never touches a course the learner paid for.
   */
  private async revokeEnrollment(
    orgId: string,
    userId: string,
    courseId: string,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.orgEnrollment.findUnique({
        where: {
          org_id_user_id_course_id: {
            org_id: orgId,
            user_id: userId,
            course_id: courseId,
          },
        },
      });
      if (!row) return false;
      await tx.orgEnrollment.delete({
        where: {
          org_id_user_id_course_id: {
            org_id: orgId,
            user_id: userId,
            course_id: courseId,
          },
        },
      });
      const [otherOrg, lti] = await Promise.all([
        tx.orgEnrollment.findFirst({ where: { purchase_id: row.purchase_id } }),
        tx.ltiEnrollment.findFirst({ where: { purchase_id: row.purchase_id } }),
      ]);
      if (otherOrg || lti) return false;
      const purchase = await tx.coursePurchase.findUnique({
        where: { id: row.purchase_id },
        include: { transaction: { select: { id: true } } },
      });
      if (!purchase || purchase.transaction || Number(purchase.amount_paid) > 0)
        return false;
      await tx.coursePurchase.update({
        where: { id: row.purchase_id },
        data: { access_revoked_at: new Date() },
      });
      return true;
    });
  }

  // ── Reports ──────────────────────────────────────────────────────────────────

  async report(orgId: string, viewer: Viewer) {
    await this.managed(orgId, viewer);
    const rows = await this.prisma.orgEnrollment.findMany({
      where: { org_id: orgId },
      orderBy: { created_at: 'asc' },
    });
    const [purchases, users, courses, activity] = await Promise.all([
      this.prisma.coursePurchase.findMany({
        where: { id: { in: rows.map((r) => r.purchase_id) } },
        select: {
          id: true,
          completion_pct: true,
          completed_at: true,
          access_revoked_at: true,
        },
      }),
      this.prisma.user.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.user_id))] } },
        select: { id: true, first_name: true, last_name: true, email: true },
      }),
      this.prisma.course.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.course_id))] } },
        select: { id: true, title: true },
      }),
      this.prisma.lessonProgress.groupBy({
        by: ['purchase_id'],
        where: { purchase_id: { in: rows.map((r) => r.purchase_id) } },
        _max: { updated_at: true },
      }),
    ]);
    const p = new Map(purchases.map((x) => [x.id, x]));
    const u = new Map(users.map((x) => [x.id, x]));
    const c = new Map(courses.map((x) => [x.id, x]));
    const a = new Map(activity.map((x) => [x.purchase_id, x._max.updated_at]));
    return rows.map((r) => {
      const purchase = p.get(r.purchase_id);
      const person = u.get(r.user_id);
      return {
        user_id: r.user_id,
        name:
          [person?.first_name, person?.last_name].filter(Boolean).join(' ') ||
          null,
        email: person?.email ?? null,
        course_id: r.course_id,
        course: c.get(r.course_id)?.title ?? null,
        assigned_at: r.created_at,
        progress_pct: purchase?.completion_pct ?? 0,
        completed_at: purchase?.completed_at ?? null,
        last_active_at: a.get(r.purchase_id) ?? null,
      };
    });
  }

  async reportCsv(orgId: string, viewer: Viewer) {
    const rows = await this.report(orgId, viewer);
    return toCsv(
      [
        'name',
        'email',
        'course',
        'assigned_at',
        'progress_pct',
        'completed_at',
        'last_active_at',
      ],
      rows.map((r) => [
        r.name,
        r.email,
        r.course,
        r.assigned_at,
        r.progress_pct,
        r.completed_at,
        r.last_active_at,
      ]),
    );
  }

  // ── Invitations, from the invited person's side ──────────────────────────────

  private async inviteByToken(token: string) {
    const invite = await this.prisma.orgInvite.findUnique({
      where: { token_hash: sha256(token) },
      include: { org: { select: { id: true, name: true, status: true } } },
    });
    if (!invite || invite.revoked_at || invite.expires_at < new Date()) {
      throw new NotFoundException(
        'This invitation has expired or was cancelled',
      );
    }
    return invite;
  }

  async previewInvite(token: string) {
    const invite = await this.inviteByToken(token);
    const inviter = await this.prisma.user.findUnique({
      where: { id: invite.invited_by },
      select: { first_name: true },
    });
    const [name, domain] = invite.email.split('@');
    return {
      organisation: invite.org.name,
      role: invite.role,
      invited_by: inviter?.first_name ?? null,
      email_hint: `${name.charAt(0)}•••@${domain}`,
      expires_at: invite.expires_at,
      accepted: !!invite.accepted_at,
    };
  }

  async acceptInvite(token: string, userId: string) {
    const invite = await this.inviteByToken(token);
    if (invite.accepted_at)
      throw new ConflictException('This invitation has already been used');
    if (invite.org.status !== 'active')
      throw new ForbiddenException('This organisation is suspended');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, is_email_verified: true },
    });
    if (!user || user.email.toLowerCase() !== invite.email) {
      throw new ForbiddenException(
        'This invitation is for another email address. Sign in with the address it was sent to.',
      );
    }
    if (!user.is_email_verified)
      throw new ForbiddenException('Confirm your email address first');
    try {
      await this.prisma.$transaction([
        this.prisma.orgMember.create({
          data: { org_id: invite.org_id, user_id: userId, role: invite.role },
        }),
        this.prisma.orgInvite.update({
          where: { id: invite.id },
          data: { accepted_at: new Date() },
        }),
      ]);
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        await this.prisma.orgInvite.update({
          where: { id: invite.id },
          data: { accepted_at: new Date() },
        });
        return { joined: true, organisation_id: invite.org_id };
      }
      throw e;
    }
    return { joined: true, organisation_id: invite.org_id };
  }
}
