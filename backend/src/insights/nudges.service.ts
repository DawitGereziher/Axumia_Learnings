import { Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';
import { addisDay } from './flags';

const DAY = 86_400_000;
const QUIET_DAYS = 7;
const GIVE_UP_DAYS = 45;
const SAME_COURSE_GAP_DAYS = 21;
const ANY_COURSE_GAP_DAYS = 7;
const MAX_PER_RUN = 500;

interface Stopped {
  user_id: string;
  course_id: string;
  title: string;
  slug: string;
  last: Date;
}

/**
 * Gentle reminders for learners who started a course and then stopped, at most one a week and
 * the same course at most every three weeks; and on Mondays a note to organisation managers
 * when members have stalled. In the app only, never by email or SMS.
 */
@Injectable()
export class NudgesService {
  private readonly logger = new Logger(NudgesService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly inbox?: NotificationsInboxService,
  ) {}

  /** Courses people have stopped: nothing done for 7 to 45 days, not finished. */
  async stopped(now = new Date(), orgId?: string): Promise<Stopped[]> {
    const quiet = new Date(now.getTime() - QUIET_DAYS * DAY);
    const oldest = new Date(now.getTime() - GIVE_UP_DAYS * DAY);
    const org = orgId
      ? Prisma.sql`AND EXISTS (SELECT 1 FROM org_enrollments oe WHERE oe.purchase_id = cp.id AND oe.org_id = ${orgId}::uuid)`
      : Prisma.empty;
    return this.prisma.$queryRaw<Stopped[]>(Prisma.sql`
      SELECT cp.user_id, cp.course_id, c.title, c.slug,
             COALESCE(MAX(lp.updated_at), cp.created_at) AS last
      FROM course_purchases cp
      JOIN courses c ON c.id = cp.course_id
      JOIN users u ON u.id = cp.user_id
      LEFT JOIN lesson_progress lp ON lp.purchase_id = cp.id
      WHERE cp.completed_at IS NULL AND cp.access_revoked_at IS NULL
        AND cp.completion_pct < 95 AND u.status = 'active' ${org}
      GROUP BY cp.id, c.title, c.slug
      HAVING COALESCE(MAX(lp.updated_at), cp.created_at) BETWEEN ${oldest} AND ${quiet}
      ORDER BY last DESC
      LIMIT 5000`);
  }

  async remindLearners(now = new Date()) {
    const rows = await this.stopped(now);
    if (!rows.length) return { reminded: 0 };
    const recent = await this.prisma.learningNudge.findMany({
      where: {
        user_id: { in: [...new Set(rows.map((r) => r.user_id))] },
        sent_at: { gt: new Date(now.getTime() - SAME_COURSE_GAP_DAYS * DAY) },
      },
    });
    const anyCutoff = now.getTime() - ANY_COURSE_GAP_DAYS * DAY;
    const blockedUser = new Set(
      recent
        .filter((r) => r.sent_at.getTime() > anyCutoff)
        .map((r) => r.user_id),
    );
    const blockedPair = new Set(
      recent.map((r) => `${r.user_id}:${r.course_id}`),
    );
    const chosen = new Map<string, Stopped>();
    for (const r of rows) {
      if (chosen.size >= MAX_PER_RUN) break;
      if (chosen.has(r.user_id) || blockedUser.has(r.user_id)) continue;
      if (blockedPair.has(`${r.user_id}:${r.course_id}`)) continue;
      chosen.set(r.user_id, r); // rows are newest first: the course they left most recently
    }
    for (const r of chosen.values()) {
      await this.inbox?.notifyEvent(
        r.user_id,
        'learning_nudge',
        { course: r.title },
        `/courses/${r.slug}/learn`,
      );
      await this.prisma.learningNudge.upsert({
        where: {
          user_id_course_id: { user_id: r.user_id, course_id: r.course_id },
        },
        create: { user_id: r.user_id, course_id: r.course_id, sent_at: now },
        update: { sent_at: now },
      });
    }
    return { reminded: chosen.size };
  }

  /** Mondays in Addis Ababa: tell owners and admins how many members have stalled. */
  async digestForManagers(now = new Date()) {
    const weekday = new Date(`${addisDay(now)}T12:00:00Z`).getUTCDay();
    if (weekday !== 1) return { organisations: 0 };
    const orgs = await this.prisma.organisation.findMany({
      where: { status: 'active' },
      select: { id: true, name: true },
    });
    let sent = 0;
    for (const o of orgs) {
      const rows = await this.stopped(now, o.id);
      const people = new Set(rows.map((r) => r.user_id)).size;
      if (!people) continue;
      const managers = await this.prisma.orgMember.findMany({
        where: { org_id: o.id, role: { in: ['owner', 'admin'] } },
        select: { user_id: true },
      });
      for (const m of managers) {
        await this.inbox?.notifyEvent(
          m.user_id,
          'org_stalled_digest',
          { org: o.name, count: people },
          `/organisations/${o.id}/dashboard`,
        );
      }
      sent++;
    }
    return { organisations: sent };
  }
}
