import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OrganisationsService } from '../organisations/organisations.service';

const DAY = 86_400_000;

/**
 * The summary an organisation's managers see first: seats, who is active, progress per course,
 * who has stalled and, for schools, how many skills members have mastered. Built from the same
 * data as the members report, so managers see nothing beyond what that report already shows.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orgs: OrganisationsService,
  ) {}

  async dashboard(
    orgId: string,
    viewer: { id: string; role: string },
    now = new Date(),
  ) {
    const rows = await this.orgs.report(orgId, viewer); // checks the viewer manages the organisation
    const org = await this.prisma.organisation.findUniqueOrThrow({
      where: { id: orgId },
      select: { name: true, seat_limit: true, kind: true },
    });
    const members = await this.prisma.orgMember.findMany({
      where: { org_id: orgId },
      select: { user_id: true },
    });
    const weekAgo = new Date(now.getTime() - 7 * DAY);
    const twoWeeksAgo = new Date(now.getTime() - 14 * DAY);

    const activeUsers = new Set(
      rows
        .filter((r) => r.last_active_at && r.last_active_at >= weekAgo)
        .map((r) => r.user_id),
    );
    const byCourse = new Map<
      string,
      {
        course: string | null;
        assigned: number;
        completed: number;
        progress: number;
      }
    >();
    for (const r of rows) {
      const c = byCourse.get(r.course_id) ?? {
        course: r.course,
        assigned: 0,
        completed: 0,
        progress: 0,
      };
      c.assigned += 1;
      c.completed += r.completed_at ? 1 : 0;
      c.progress += r.progress_pct;
      byCourse.set(r.course_id, c);
    }
    const stalled = rows
      .filter(
        (r) =>
          !r.completed_at &&
          r.assigned_at < twoWeeksAgo &&
          (!r.last_active_at || r.last_active_at < twoWeeksAgo),
      )
      .map((r) => ({
        user_id: r.user_id,
        name: r.name,
        course: r.course,
        progress_pct: r.progress_pct,
        last_active_at: r.last_active_at,
      }))
      .slice(0, 50);

    let skills: {
      members_practising: number;
      mastered_total: number;
      average_mastered: number;
    } | null = null;
    if (org.kind === 'school' && members.length) {
      const grouped = await this.prisma.skillMastery.groupBy({
        by: ['user_id'],
        where: {
          user_id: { in: members.map((m) => m.user_id) },
          mastered_at: { not: null },
        },
        _count: { _all: true },
      });
      const total = grouped.reduce((n, g) => n + g._count._all, 0);
      skills = {
        members_practising: grouped.length,
        mastered_total: total,
        average_mastered: Math.round((total / members.length) * 10) / 10,
      };
    }

    return {
      organisation: org.name,
      kind: org.kind,
      seats: { limit: org.seat_limit, members: members.length },
      assignments: rows.length,
      completed: rows.filter((r) => r.completed_at).length,
      average_progress: rows.length
        ? Math.round(rows.reduce((n, r) => n + r.progress_pct, 0) / rows.length)
        : 0,
      active_last_7_days: activeUsers.size,
      courses: [...byCourse.entries()]
        .map(([course_id, c]) => ({
          course_id,
          course: c.course,
          assigned: c.assigned,
          completed: c.completed,
          average_progress: Math.round(c.progress / c.assigned),
        }))
        .sort((a, b) => b.assigned - a.assigned),
      stalled,
      skills,
    };
  }
}
