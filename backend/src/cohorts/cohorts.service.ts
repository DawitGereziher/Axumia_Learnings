import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isMinor } from '../leaderboard/scoring';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';
import {
  checkScores,
  classWindow,
  cleanPost,
  cohortWeek,
  Criterion,
  formGroups,
  isJoinable,
  isMeetingLink,
  joinCode,
  normaliseCode,
  pickForReview,
} from './cohort-rules';

type Actor = { id: string; role: string };

export interface CohortInput {
  course_id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  capacity?: number;
  status?: string;
  schedule?: { week: number; title: string; lesson_ids?: string[] }[];
}

const rubricOf = (json: Prisma.JsonValue): Criterion[] =>
  Array.isArray(json)
    ? (json as { criterion?: unknown; max?: unknown }[])
        .filter((c) => typeof c?.criterion === 'string' && Number(c.max) > 0)
        .map((c) => ({
          criterion: c.criterion as string,
          max: Math.floor(Number(c.max)),
        }))
    : [];

/**
 * Cohorts (phase E, docs/COHORTS.md): a course taken together on a schedule, with live classes,
 * study groups, peer-reviewed assignments and group challenges.
 */
@Injectable()
export class CohortsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly inbox?: NotificationsInboxService,
  ) {}

  // ── Access ────────────────────────────────────────────────────────────────

  private async courseOwner(courseId: string) {
    const c = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        title: true,
        instructor: { select: { user_id: true } },
      },
    });
    if (!c) throw new NotFoundException('Course not found');
    return c;
  }

  private async cohort(id: string) {
    const c = await this.prisma.cohort.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Cohort not found');
    return c;
  }

  /** The course's instructor, an admin, or a mentor of the cohort. */
  private async assertStaff(
    cohortId: string,
    actor: Actor,
    allowMentor = true,
  ) {
    const c = await this.cohort(cohortId);
    if (actor.role === 'admin') return c;
    const course = await this.courseOwner(c.course_id);
    if (course.instructor.user_id === actor.id) return c;
    if (allowMentor) {
      const m = await this.prisma.cohortMember.findUnique({
        where: {
          cohort_id_user_id: { cohort_id: cohortId, user_id: actor.id },
        },
      });
      if (m?.role === 'mentor') return c;
    }
    throw new ForbiddenException(
      'Only the course’s instructor can manage this cohort',
    );
  }

  private async isStaff(cohortId: string, actor: Actor) {
    try {
      await this.assertStaff(cohortId, actor);
      return true;
    } catch {
      return false;
    }
  }

  private async assertMember(cohortId: string, userId: string) {
    const m = await this.prisma.cohortMember.findUnique({
      where: { cohort_id_user_id: { cohort_id: cohortId, user_id: userId } },
    });
    if (!m) throw new ForbiddenException('Join this cohort first');
    return m;
  }

  private async enrolled(userId: string, courseId: string) {
    return !!(await this.prisma.coursePurchase.findFirst({
      where: { user_id: userId, course_id: courseId, access_revoked_at: null },
      select: { id: true },
    }));
  }

  // ── Instructor: cohorts ───────────────────────────────────────────────────

  async create(actor: Actor, dto: CohortInput) {
    const course = await this.courseOwner(dto.course_id);
    if (actor.role !== 'admin' && course.instructor.user_id !== actor.id) {
      throw new ForbiddenException('You do not own this course');
    }
    const starts = new Date(`${dto.starts_on}T00:00:00Z`);
    const ends = new Date(`${dto.ends_on}T00:00:00Z`);
    if (!(ends > starts))
      throw new BadRequestException('The cohort must end after it starts');
    for (let i = 0; i < 5; i++) {
      try {
        return await this.prisma.cohort.create({
          data: {
            course_id: dto.course_id,
            name: dto.name,
            starts_on: starts,
            ends_on: ends,
            capacity: dto.capacity ?? 40,
            status: dto.status ?? 'draft',
            schedule: (dto.schedule ?? []) as unknown as Prisma.InputJsonValue,
            join_code: joinCode(),
            created_by: actor.id,
          },
        });
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        )
          continue;
        throw err;
      }
    }
    throw new ConflictException('Could not make a join code; try again');
  }

  async update(actor: Actor, id: string, dto: Partial<CohortInput>) {
    await this.assertStaff(id, actor, false);
    return this.prisma.cohort.update({
      where: { id },
      data: {
        name: dto.name,
        starts_on: dto.starts_on
          ? new Date(`${dto.starts_on}T00:00:00Z`)
          : undefined,
        ends_on: dto.ends_on ? new Date(`${dto.ends_on}T00:00:00Z`) : undefined,
        capacity: dto.capacity,
        status: dto.status,
        schedule: dto.schedule
          ? (dto.schedule as unknown as Prisma.InputJsonValue)
          : undefined,
      },
    });
  }

  async forCourse(actor: Actor, courseId: string) {
    const course = await this.courseOwner(courseId);
    const staff =
      actor.role === 'admin' || course.instructor.user_id === actor.id;
    const rows = await this.prisma.cohort.findMany({
      where: {
        course_id: courseId,
        ...(staff ? {} : { status: { in: ['open', 'running'] } }),
      },
      orderBy: { starts_on: 'asc' },
      include: { _count: { select: { members: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      starts_on: r.starts_on,
      ends_on: r.ends_on,
      status: r.status,
      capacity: r.capacity,
      members: r._count.members,
      ...(staff ? { join_code: r.join_code } : {}),
    }));
  }

  async addMember(
    actor: Actor,
    cohortId: string,
    dto: { email: string; role?: 'learner' | 'mentor' },
  ) {
    const c = await this.assertStaff(cohortId, actor, false);
    const user = await this.prisma.user.findFirst({
      where: { email: dto.email.trim().toLowerCase(), status: 'active' },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('No account with that email');
    const role = dto.role ?? 'learner';
    if (role === 'learner' && !(await this.enrolled(user.id, c.course_id))) {
      throw new BadRequestException(
        'This person is not enrolled in the course',
      );
    }
    await this.assertRoom(c);
    await this.prisma.cohortMember.upsert({
      where: { cohort_id_user_id: { cohort_id: cohortId, user_id: user.id } },
      create: { cohort_id: cohortId, user_id: user.id, role },
      update: { role },
    });
    return { added: true, user_id: user.id, role };
  }

  async removeMember(actor: Actor, cohortId: string, userId: string) {
    await this.assertStaff(cohortId, actor, false);
    await this.leaveInternal(cohortId, userId);
    return { removed: true };
  }

  private async assertRoom(c: { id: string; capacity: number }) {
    const n = await this.prisma.cohortMember.count({
      where: { cohort_id: c.id, role: 'learner' },
    });
    if (n >= c.capacity) throw new ConflictException('This cohort is full');
  }

  async members(actor: Actor, cohortId: string) {
    await this.assertStaff(cohortId, actor);
    const rows = await this.prisma.cohortMember.findMany({
      where: { cohort_id: cohortId },
    });
    const users = await this.prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.user_id) } },
      select: { id: true, first_name: true, last_name: true, email: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return rows.map((r) => ({ ...r, user: byId.get(r.user_id) ?? null }));
  }

  // ── Learner: joining ──────────────────────────────────────────────────────

  async mine(userId: string) {
    const rows = await this.prisma.cohortMember.findMany({
      where: { user_id: userId },
      include: { cohort: true },
      orderBy: { joined_at: 'desc' },
    });
    return rows.map((r) => ({
      id: r.cohort.id,
      course_id: r.cohort.course_id,
      name: r.cohort.name,
      starts_on: r.cohort.starts_on,
      ends_on: r.cohort.ends_on,
      status: r.cohort.status,
      role: r.role,
    }));
  }

  async join(userId: string, dto: { cohort_id?: string; join_code?: string }) {
    const c = dto.cohort_id
      ? await this.prisma.cohort.findUnique({ where: { id: dto.cohort_id } })
      : dto.join_code
        ? await this.prisma.cohort.findUnique({
            where: { join_code: normaliseCode(dto.join_code) },
          })
        : null;
    if (!c) throw new NotFoundException('Cohort not found');
    if (c.status !== 'open' && c.status !== 'running') {
      throw new ConflictException('This cohort is not taking new members');
    }
    // A join code works on its own; without one, a cohort must be open to everyone enrolled
    if (!(await this.enrolled(userId, c.course_id))) {
      throw new ForbiddenException('Enrol in the course to join its cohort');
    }
    const existing = await this.prisma.cohortMember.findUnique({
      where: { cohort_id_user_id: { cohort_id: c.id, user_id: userId } },
    });
    if (existing) return { joined: true, cohort_id: c.id };
    await this.assertRoom(c);
    await this.prisma.cohortMember.create({
      data: { cohort_id: c.id, user_id: userId },
    });
    return { joined: true, cohort_id: c.id };
  }

  private async leaveInternal(cohortId: string, userId: string) {
    await this.prisma.$transaction([
      this.prisma.studyGroupMember.deleteMany({
        where: { user_id: userId, group: { cohort_id: cohortId } },
      }),
      this.prisma.cohortMember.deleteMany({
        where: { cohort_id: cohortId, user_id: userId },
      }),
    ]);
  }

  async leave(userId: string, cohortId: string) {
    await this.assertMember(cohortId, userId);
    await this.leaveInternal(cohortId, userId);
    return { left: true };
  }

  /** Everything a member sees: this week's plan, classes, their group, work and challenges. */
  async overview(actor: Actor, cohortId: string, now = new Date()) {
    const c = await this.cohort(cohortId);
    const staff = await this.isStaff(cohortId, actor);
    const me = staff ? null : await this.assertMember(cohortId, actor.id);
    const course = await this.courseOwner(c.course_id);

    const schedule = (Array.isArray(c.schedule) ? c.schedule : []) as {
      week: number;
      title: string;
      lesson_ids?: string[];
    }[];
    const done = new Set(
      (
        await this.prisma.lessonProgress.findMany({
          where: {
            completed: true,
            purchase: { user_id: actor.id, course_id: c.course_id },
          },
          select: { lesson_id: true },
        })
      ).map((p) => p.lesson_id),
    );
    const classes = await this.prisma.liveClass.findMany({
      where: { cohort_id: cohortId, status: 'scheduled' },
      orderBy: { starts_at: 'asc' },
    });
    const group = staff
      ? null
      : await this.prisma.studyGroup.findFirst({
          where: {
            cohort_id: cohortId,
            members: { some: { user_id: actor.id } },
          },
          include: { members: true },
        });
    const assignments = await this.prisma.cohortAssignment.findMany({
      where: { cohort_id: cohortId },
      orderBy: { due_at: 'asc' },
    });
    const mySubs = await this.prisma.assignmentSubmission.findMany({
      where: {
        user_id: actor.id,
        assignment_id: { in: assignments.map((a) => a.id) },
      },
      select: { assignment_id: true },
    });
    const myReviews = await this.prisma.peerReview.findMany({
      where: {
        reviewer_id: actor.id,
        submission: { assignment_id: { in: assignments.map((a) => a.id) } },
      },
      select: { status: true, submission: { select: { assignment_id: true } } },
    });

    return {
      id: c.id,
      name: c.name,
      status: c.status,
      course: { id: course.id, title: course.title },
      starts_on: c.starts_on,
      ends_on: c.ends_on,
      week: cohortWeek(c.starts_on, now),
      role: staff ? 'staff' : me!.role,
      join_code: staff ? c.join_code : undefined,
      schedule: schedule.map((w) => ({
        ...w,
        done: (w.lesson_ids ?? []).filter((id) => done.has(id)).length,
        total: (w.lesson_ids ?? []).length,
      })),
      classes: classes
        .filter(
          (k) =>
            classWindow(k.starts_at, k.duration_min).ends >=
            new Date(now.getTime() - 7 * 86_400_000),
        )
        .map((k) => ({
          id: k.id,
          title: k.title,
          starts_at: k.starts_at,
          duration_min: k.duration_min,
          joinable: isJoinable(k.starts_at, k.duration_min, now),
          ended: classWindow(k.starts_at, k.duration_min).ends < now,
          recording_url: k.recording_url,
          ...(staff ? { meeting_link: k.meeting_link } : {}),
        })),
      group: group
        ? { id: group.id, name: group.name, size: group.members.length }
        : null,
      assignments: assignments.map((a) => ({
        id: a.id,
        title: a.title,
        due_at: a.due_at,
        submitted: mySubs.some((s) => s.assignment_id === a.id),
        reviews_done: myReviews.filter(
          (r) => r.submission.assignment_id === a.id && r.status === 'done',
        ).length,
        reviews_expected: a.reviews_per_submission,
      })),
      challenges: await this.challengeBoard(cohortId, now, group?.id ?? null),
    };
  }

  // ── Live classes ──────────────────────────────────────────────────────────

  async scheduleClass(
    actor: Actor,
    cohortId: string,
    dto: {
      title: string;
      starts_at: string;
      duration_min?: number;
      meeting_link?: string;
    },
  ) {
    const c = await this.assertStaff(cohortId, actor);
    if (dto.meeting_link && !isMeetingLink(dto.meeting_link)) {
      throw new BadRequestException(
        'Use a Google Meet, Zoom or Teams meeting link',
      );
    }
    const k = await this.prisma.liveClass.create({
      data: {
        cohort_id: cohortId,
        title: dto.title,
        starts_at: new Date(dto.starts_at),
        duration_min: dto.duration_min ?? 60,
        meeting_link: dto.meeting_link?.trim() ?? null,
      },
    });
    const members = await this.prisma.cohortMember.findMany({
      where: { cohort_id: cohortId },
      select: { user_id: true },
    });
    for (const m of members) {
      await this.inbox
        ?.notifyEvent(
          m.user_id,
          'cohort_class_scheduled',
          { cohort: c.name, title: k.title, when: k.starts_at.toISOString() },
          `/cohorts/${cohortId}`,
        )
        .catch(() => undefined);
    }
    return k;
  }

  async updateClass(
    actor: Actor,
    classId: string,
    dto: {
      title?: string;
      starts_at?: string;
      duration_min?: number;
      meeting_link?: string | null;
      recording_url?: string | null;
      status?: string;
    },
  ) {
    const k = await this.prisma.liveClass.findUnique({
      where: { id: classId },
    });
    if (!k) throw new NotFoundException('Class not found');
    await this.assertStaff(k.cohort_id, actor);
    if (dto.meeting_link && !isMeetingLink(dto.meeting_link)) {
      throw new BadRequestException(
        'Use a Google Meet, Zoom or Teams meeting link',
      );
    }
    if (dto.recording_url && !/^https:\/\//.test(dto.recording_url)) {
      throw new BadRequestException(
        'The recording link must start with https://',
      );
    }
    return this.prisma.liveClass.update({
      where: { id: classId },
      data: {
        title: dto.title,
        starts_at: dto.starts_at ? new Date(dto.starts_at) : undefined,
        duration_min: dto.duration_min,
        meeting_link:
          dto.meeting_link === undefined
            ? undefined
            : dto.meeting_link?.trim() || null,
        recording_url:
          dto.recording_url === undefined
            ? undefined
            : dto.recording_url || null,
        status: dto.status,
      },
    });
  }

  /** A member joining: gives the link inside the class window, and marks them present. */
  async joinClass(userId: string, classId: string, now = new Date()) {
    const k = await this.prisma.liveClass.findUnique({
      where: { id: classId },
    });
    if (!k || k.status !== 'scheduled')
      throw new NotFoundException('Class not found');
    await this.assertMember(k.cohort_id, userId);
    if (!isJoinable(k.starts_at, k.duration_min, now)) {
      throw new ConflictException('The link opens 15 minutes before the class');
    }
    if (!k.meeting_link)
      throw new ConflictException(
        'The instructor has not added the meeting link yet',
      );
    await this.prisma.liveClassAttendance.upsert({
      where: {
        live_class_id_user_id: { live_class_id: classId, user_id: userId },
      },
      create: { live_class_id: classId, user_id: userId, joined_at: now },
      update: {},
    });
    return { meeting_link: k.meeting_link };
  }

  async attendance(actor: Actor, classId: string) {
    const k = await this.prisma.liveClass.findUnique({
      where: { id: classId },
    });
    if (!k) throw new NotFoundException('Class not found');
    await this.assertStaff(k.cohort_id, actor);
    const [present, members] = await Promise.all([
      this.prisma.liveClassAttendance.findMany({
        where: { live_class_id: classId },
      }),
      this.prisma.cohortMember.count({
        where: { cohort_id: k.cohort_id, role: 'learner' },
      }),
    ]);
    return {
      present: present.length,
      members,
      user_ids: present.map((p) => p.user_id),
    };
  }

  // ── Study groups ──────────────────────────────────────────────────────────

  /** Replaces the cohort's study groups with fresh ones of about `size`. */
  async autoGroups(actor: Actor, cohortId: string, size = 5) {
    await this.assertStaff(cohortId, actor, false);
    const members = await this.prisma.cohortMember.findMany({
      where: { cohort_id: cohortId, role: 'learner' },
      select: { user_id: true },
    });
    const ages = await this.prisma.user.findMany({
      where: { id: { in: members.map((m) => m.user_id) } },
      select: { id: true, age_status: true },
    });
    const minor = new Map(ages.map((a) => [a.id, isMinor(a.age_status)]));
    const groups = formGroups(
      members.map((m) => ({
        user_id: m.user_id,
        minor: minor.get(m.user_id) ?? false,
      })),
      size,
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.studyGroup.deleteMany({ where: { cohort_id: cohortId } });
      for (const [i, ids] of groups.entries()) {
        await tx.studyGroup.create({
          data: {
            cohort_id: cohortId,
            name: `Group ${i + 1}`,
            members: { create: ids.map((user_id) => ({ user_id })) },
          },
        });
      }
    });
    return { groups: groups.length, sizes: groups.map((g) => g.length) };
  }

  private async assertGroupAccess(groupId: string, actor: Actor) {
    const g = await this.prisma.studyGroup.findUnique({
      where: { id: groupId },
      include: { members: true },
    });
    if (!g) throw new NotFoundException('Group not found');
    if (g.members.some((m) => m.user_id === actor.id))
      return { group: g, staff: false };
    if (await this.isStaff(g.cohort_id, actor))
      return { group: g, staff: true };
    throw new ForbiddenException('This group is for its members');
  }

  async group(actor: Actor, groupId: string) {
    const { group } = await this.assertGroupAccess(groupId, actor);
    const users = await this.prisma.user.findMany({
      where: { id: { in: group.members.map((m) => m.user_id) } },
      select: { id: true, first_name: true },
    });
    const posts = await this.prisma.studyGroupPost.findMany({
      where: { group_id: groupId, hidden_at: null },
      orderBy: { created_at: 'asc' },
      take: 200,
    });
    const names = new Map(users.map((u) => [u.id, u.first_name || null]));
    return {
      id: group.id,
      name: group.name,
      cohort_id: group.cohort_id,
      members: users.map((u) => ({ id: u.id, first_name: u.first_name })),
      posts: posts.map((p) => ({
        id: p.id,
        body: p.body,
        created_at: p.created_at,
        mine: p.user_id === actor.id,
        author: names.get(p.user_id) ?? null,
      })),
    };
  }

  async post(actor: Actor, groupId: string, body: string) {
    await this.assertGroupAccess(groupId, actor);
    const text = cleanPost(body);
    if (text.length < 1) throw new BadRequestException('Write something first');
    return this.prisma.studyGroupPost.create({
      data: { group_id: groupId, user_id: actor.id, body: text.slice(0, 2000) },
      select: { id: true, body: true, created_at: true },
    });
  }

  async deletePost(actor: Actor, postId: string) {
    const p = await this.prisma.studyGroupPost.findUnique({
      where: { id: postId },
      include: { group: true },
    });
    if (!p) throw new NotFoundException('Post not found');
    if (
      p.user_id !== actor.id &&
      !(await this.isStaff(p.group.cohort_id, actor))
    ) {
      throw new ForbiddenException('You can delete your own posts');
    }
    await this.prisma.studyGroupPost.delete({ where: { id: postId } });
    return { deleted: true };
  }

  async reportPost(actor: Actor, postId: string) {
    const p = await this.prisma.studyGroupPost.findUnique({
      where: { id: postId },
    });
    if (!p) throw new NotFoundException('Post not found');
    await this.assertGroupAccess(p.group_id, actor);
    await this.prisma.studyGroupPost.update({
      where: { id: postId },
      data: { reported_at: new Date() },
    });
    return { reported: true };
  }

  async reportedPosts(actor: Actor, cohortId: string) {
    await this.assertStaff(cohortId, actor);
    return this.prisma.studyGroupPost.findMany({
      where: {
        group: { cohort_id: cohortId },
        reported_at: { not: null },
        hidden_at: null,
      },
      orderBy: { reported_at: 'desc' },
      select: {
        id: true,
        body: true,
        reported_at: true,
        user_id: true,
        group: { select: { id: true, name: true } },
      },
    });
  }

  async hidePost(actor: Actor, postId: string) {
    const p = await this.prisma.studyGroupPost.findUnique({
      where: { id: postId },
      include: { group: true },
    });
    if (!p) throw new NotFoundException('Post not found');
    await this.assertStaff(p.group.cohort_id, actor);
    await this.prisma.studyGroupPost.update({
      where: { id: postId },
      data: { hidden_at: new Date() },
    });
    return { hidden: true };
  }

  // ── Peer-reviewed assignments ─────────────────────────────────────────────

  async createAssignment(
    actor: Actor,
    cohortId: string,
    dto: {
      title: string;
      instructions: string;
      due_at: string;
      reviews_per_submission?: number;
      rubric: Criterion[];
    },
  ) {
    await this.assertStaff(cohortId, actor);
    if (dto.rubric.length === 0)
      throw new BadRequestException('Add at least one rubric line');
    return this.prisma.cohortAssignment.create({
      data: {
        cohort_id: cohortId,
        title: dto.title,
        instructions: dto.instructions,
        due_at: new Date(dto.due_at),
        reviews_per_submission: dto.reviews_per_submission ?? 2,
        rubric: dto.rubric as unknown as Prisma.InputJsonValue,
      },
    });
  }

  private async assignment(id: string) {
    const a = await this.prisma.cohortAssignment.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Assignment not found');
    return a;
  }

  async submit(
    userId: string,
    assignmentId: string,
    body: string,
    now = new Date(),
  ) {
    const a = await this.assignment(assignmentId);
    await this.assertMember(a.cohort_id, userId);
    const started = await this.prisma.peerReview.count({
      where: { submission: { assignment_id: assignmentId, user_id: userId } },
    });
    if (started > 0)
      throw new ConflictException(
        'Classmates have started reviewing this work, so it can’t change',
      );
    const late = now > a.due_at;
    const s = await this.prisma.assignmentSubmission.upsert({
      where: {
        assignment_id_user_id: { assignment_id: assignmentId, user_id: userId },
      },
      create: {
        assignment_id: assignmentId,
        user_id: userId,
        body: body.trim(),
      },
      update: { body: body.trim() },
    });
    return { id: s.id, late };
  }

  /** Hands a reviewer the next classmate's work (without the author's name). */
  async reviewNext(userId: string, assignmentId: string) {
    const a = await this.assignment(assignmentId);
    await this.assertMember(a.cohort_id, userId);
    const mine = await this.prisma.assignmentSubmission.findUnique({
      where: {
        assignment_id_user_id: { assignment_id: assignmentId, user_id: userId },
      },
    });
    if (!mine) throw new ConflictException('Hand in your own work first');
    const open = await this.prisma.peerReview.findFirst({
      where: {
        reviewer_id: userId,
        status: 'assigned',
        submission: { assignment_id: assignmentId },
      },
      include: { submission: true },
    });
    if (open) return this.reviewView(open.id, open.submission.body, a);
    const subs = await this.prisma.assignmentSubmission.findMany({
      where: { assignment_id: assignmentId },
      include: { _count: { select: { reviews: true } } },
    });
    const had = await this.prisma.peerReview.findMany({
      where: {
        reviewer_id: userId,
        submission: { assignment_id: assignmentId },
      },
      select: { submission_id: true },
    });
    const pick = pickForReview(
      subs.map((s) => ({
        id: s.id,
        user_id: s.user_id,
        reviews: s._count.reviews,
        submitted_at: s.submitted_at,
      })),
      userId,
      new Set(had.map((h) => h.submission_id)),
      a.reviews_per_submission,
    );
    if (!pick) return { review: null };
    const r = await this.prisma.peerReview.create({
      data: { submission_id: pick, reviewer_id: userId },
    });
    return this.reviewView(r.id, subs.find((s) => s.id === pick)!.body, a);
  }

  private reviewView(
    id: string,
    body: string,
    a: { title: string; instructions: string; rubric: Prisma.JsonValue },
  ) {
    return {
      review: {
        id,
        body,
        assignment: {
          title: a.title,
          instructions: a.instructions,
          rubric: rubricOf(a.rubric),
        },
      },
    };
  }

  async saveReview(
    userId: string,
    reviewId: string,
    dto: { scores: Record<string, unknown>; comment?: string },
  ) {
    const r = await this.prisma.peerReview.findUnique({
      where: { id: reviewId },
      include: { submission: { include: { assignment: true } } },
    });
    if (!r || r.reviewer_id !== userId)
      throw new NotFoundException('Review not found');
    let scores: Record<string, number>;
    try {
      scores = checkScores(
        rubricOf(r.submission.assignment.rubric),
        dto.scores ?? {},
      );
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
    const comment = dto.comment ? cleanPost(dto.comment).slice(0, 2000) : null;
    const saved = await this.prisma.peerReview.update({
      where: { id: reviewId },
      data: { scores, comment, status: 'done', done_at: new Date() },
    });
    if (r.status !== 'done') {
      await this.inbox
        ?.notifyEvent(
          r.submission.user_id,
          'cohort_review_received',
          { assignment: r.submission.assignment.title },
          `/cohorts/${r.submission.assignment.cohort_id}`,
        )
        .catch(() => undefined);
    }
    return { id: saved.id, status: saved.status };
  }

  /** My work and the reviews it got, without reviewers' names. */
  async myWork(userId: string, assignmentId: string) {
    const a = await this.assignment(assignmentId);
    await this.assertMember(a.cohort_id, userId);
    const s = await this.prisma.assignmentSubmission.findUnique({
      where: {
        assignment_id_user_id: { assignment_id: assignmentId, user_id: userId },
      },
      include: {
        reviews: {
          where: { status: 'done' },
          select: { scores: true, comment: true, done_at: true },
        },
      },
    });
    const rubric = rubricOf(a.rubric);
    const avg: Record<string, number> = {};
    if (s?.reviews.length) {
      for (const c of rubric) {
        const vals = s.reviews.map((r) =>
          Number(
            (r.scores as Record<string, number> | null)?.[c.criterion] ?? 0,
          ),
        );
        avg[c.criterion] =
          Math.round((vals.reduce((x, y) => x + y, 0) / vals.length) * 10) / 10;
      }
    }
    return {
      assignment: {
        id: a.id,
        title: a.title,
        instructions: a.instructions,
        due_at: a.due_at,
        rubric,
        reviews_per_submission: a.reviews_per_submission,
      },
      submission: s
        ? { id: s.id, body: s.body, submitted_at: s.submitted_at }
        : null,
      reviews: s?.reviews ?? [],
      average: avg,
    };
  }

  async submissions(actor: Actor, assignmentId: string) {
    const a = await this.assignment(assignmentId);
    await this.assertStaff(a.cohort_id, actor);
    return this.prisma.assignmentSubmission.findMany({
      where: { assignment_id: assignmentId },
      orderBy: { submitted_at: 'asc' },
      include: {
        reviews: {
          select: {
            reviewer_id: true,
            status: true,
            scores: true,
            comment: true,
          },
        },
      },
    });
  }

  // ── Group challenges ──────────────────────────────────────────────────────

  async createChallenge(
    actor: Actor,
    cohortId: string,
    dto: {
      title: string;
      goal: 'practice_answers' | 'lessons_completed';
      target: number;
      starts_at: string;
      ends_at: string;
    },
  ) {
    await this.assertStaff(cohortId, actor);
    const starts = new Date(dto.starts_at);
    const ends = new Date(dto.ends_at);
    if (!(ends > starts))
      throw new BadRequestException('The challenge must end after it starts');
    return this.prisma.cohortChallenge.create({
      data: {
        cohort_id: cohortId,
        title: dto.title,
        goal: dto.goal,
        target: dto.target,
        starts_at: starts,
        ends_at: ends,
      },
    });
  }

  /** Each group's progress toward each challenge, from the learning event stream. */
  private async challengeBoard(
    cohortId: string,
    now: Date,
    myGroupId: string | null,
  ) {
    const [challenges, groups] = await Promise.all([
      this.prisma.cohortChallenge.findMany({
        where: {
          cohort_id: cohortId,
          ends_at: { gte: new Date(now.getTime() - 14 * 86_400_000) },
        },
        orderBy: { starts_at: 'asc' },
      }),
      this.prisma.studyGroup.findMany({
        where: { cohort_id: cohortId },
        include: { members: true },
      }),
    ]);
    const cohort = await this.cohort(cohortId);
    const out: Record<string, unknown>[] = [];
    for (const ch of challenges) {
      const ids = groups.flatMap((g) => g.members.map((m) => m.user_id));
      const where: Prisma.LearningEventWhereInput = {
        user_id: { in: ids },
        occurred_at: {
          gte: ch.starts_at,
          lte: ch.ends_at < now ? ch.ends_at : now,
        },
        ...(ch.goal === 'practice_answers'
          ? {
              kind: 'answer',
              source: { in: ['practice', 'review', 'placement', 'exam'] },
            }
          : { kind: 'lesson_completed', course_id: cohort.course_id }),
      };
      const counts = ids.length
        ? await this.prisma.learningEvent.groupBy({
            by: ['user_id'],
            where,
            _count: { _all: true },
          })
        : [];
      const per = new Map(counts.map((c) => [c.user_id, c._count._all]));
      const board = groups
        .map((g) => {
          const total = g.members.reduce(
            (n, m) => n + (per.get(m.user_id) ?? 0),
            0,
          );
          return {
            group_id: g.id,
            name: g.name,
            progress: total,
            done: total >= ch.target,
            mine: g.id === myGroupId,
          };
        })
        .sort((x, y) => y.progress - x.progress);
      out.push({
        id: ch.id,
        title: ch.title,
        goal: ch.goal,
        target: ch.target,
        starts_at: ch.starts_at,
        ends_at: ch.ends_at,
        open: now >= ch.starts_at && now <= ch.ends_at,
        groups: board,
      });
    }
    return out;
  }
}
