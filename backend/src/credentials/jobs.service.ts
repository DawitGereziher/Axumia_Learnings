import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isMinor } from '../leaderboard/scoring';
import { joinCode } from '../cohorts/cohort-rules';
import { jobMatch } from './badge-credential';

const JOB_TYPES = [
  'full_time',
  'part_time',
  'internship',
  'apprenticeship',
  'contract',
];

export interface JobInput {
  title: string;
  description: string;
  location?: string | null;
  employment_type: string;
  skill_ids?: string[];
  closes_on?: string | null;
  status?: 'open' | 'closed';
}

/**
 * Jobs posted by organisations, matched to learners' mastered skills, and supervised mock
 * exam windows that organisations run for their members (phase F, docs/CREDENTIALS.md).
 */
@Injectable()
export class JobsService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertOrgAdmin(orgId: string, userId: string) {
    const m = await this.prisma.orgMember.findUnique({
      where: { org_id_user_id: { org_id: orgId, user_id: userId } },
      select: { role: true },
    });
    if (!m || (m.role !== 'owner' && m.role !== 'admin')) {
      throw new ForbiddenException(
        'Only the organisation’s owners and admins can do this',
      );
    }
    const org = await this.prisma.organisation.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, status: true },
    });
    if (!org || org.status !== 'active')
      throw new NotFoundException('Organisation not found');
    return org;
  }

  // ── Employers ─────────────────────────────────────────────────────────────

  async createJob(userId: string, orgId: string, dto: JobInput) {
    await this.assertOrgAdmin(orgId, userId);
    if (!JOB_TYPES.includes(dto.employment_type))
      throw new BadRequestException('Unknown kind of job');
    const skills = await this.checkSkills(dto.skill_ids ?? []);
    return this.prisma.jobPosting.create({
      data: {
        org_id: orgId,
        title: dto.title,
        description: dto.description,
        location: dto.location ?? null,
        employment_type: dto.employment_type,
        skill_ids: skills,
        closes_on: dto.closes_on
          ? new Date(`${dto.closes_on}T00:00:00Z`)
          : null,
        created_by: userId,
      },
    });
  }

  async updateJob(userId: string, jobId: string, dto: Partial<JobInput>) {
    const job = await this.prisma.jobPosting.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Job not found');
    await this.assertOrgAdmin(job.org_id, userId);
    if (dto.employment_type && !JOB_TYPES.includes(dto.employment_type))
      throw new BadRequestException('Unknown kind of job');
    return this.prisma.jobPosting.update({
      where: { id: jobId },
      data: {
        title: dto.title,
        description: dto.description,
        location: dto.location,
        employment_type: dto.employment_type,
        skill_ids: dto.skill_ids
          ? await this.checkSkills(dto.skill_ids)
          : undefined,
        closes_on:
          dto.closes_on === undefined
            ? undefined
            : dto.closes_on
              ? new Date(`${dto.closes_on}T00:00:00Z`)
              : null,
        status: dto.status,
      },
    });
  }

  private async checkSkills(ids: string[]) {
    const unique = [...new Set(ids)];
    const found = await this.prisma.skill.count({
      where: { id: { in: unique }, is_active: true },
    });
    if (found !== unique.length)
      throw new BadRequestException('A skill in the list does not exist');
    return unique;
  }

  async orgJobs(userId: string, orgId: string) {
    await this.assertOrgAdmin(orgId, userId);
    return this.prisma.jobPosting.findMany({
      where: { org_id: orgId },
      orderBy: { created_at: 'desc' },
      include: { _count: { select: { applications: true } } },
    });
  }

  async applications(userId: string, jobId: string) {
    const job = await this.prisma.jobPosting.findUnique({
      where: { id: jobId },
    });
    if (!job) throw new NotFoundException('Job not found');
    await this.assertOrgAdmin(job.org_id, userId);
    const rows = await this.prisma.jobApplication.findMany({
      where: { job_id: jobId, status: { not: 'withdrawn' } },
      orderBy: { created_at: 'asc' },
    });
    // Opening the list marks new applications as seen
    await this.prisma.jobApplication.updateMany({
      where: { job_id: jobId, status: 'submitted' },
      data: { status: 'seen' },
    });
    return rows.map((r) => ({
      id: r.id,
      status: r.status === 'submitted' ? 'seen' : r.status,
      message: r.message,
      shared: r.shared,
      created_at: r.created_at,
    }));
  }

  async setApplicationStatus(
    userId: string,
    applicationId: string,
    status: 'shortlisted' | 'declined' | 'seen',
  ) {
    const a = await this.prisma.jobApplication.findUnique({
      where: { id: applicationId },
      include: { job: true },
    });
    if (!a) throw new NotFoundException('Application not found');
    await this.assertOrgAdmin(a.job.org_id, userId);
    if (a.status === 'withdrawn')
      throw new ConflictException('The applicant withdrew');
    return this.prisma.jobApplication.update({
      where: { id: applicationId },
      data: { status },
      select: { id: true, status: true },
    });
  }

  // ── Learners ──────────────────────────────────────────────────────────────

  /** Open jobs, best match to my mastered skills first. */
  async board(userId: string, now = new Date()) {
    const [jobs, mastered, mine] = await Promise.all([
      this.prisma.jobPosting.findMany({
        where: {
          status: 'open',
          OR: [
            { closes_on: null },
            { closes_on: { gte: new Date(now.toISOString().slice(0, 10)) } },
          ],
        },
        orderBy: { created_at: 'desc' },
        take: 200,
      }),
      this.prisma.skillMastery.findMany({
        where: { user_id: userId, mastered_at: { not: null } },
        select: { skill_id: true },
      }),
      this.prisma.jobApplication.findMany({
        where: { user_id: userId },
        select: { job_id: true, status: true },
      }),
    ]);
    const have = new Set(mastered.map((m) => m.skill_id));
    const orgs = await this.prisma.organisation.findMany({
      where: { id: { in: [...new Set(jobs.map((j) => j.org_id))] } },
      select: { id: true, name: true },
    });
    const skillNames = await this.prisma.skill.findMany({
      where: { id: { in: [...new Set(jobs.flatMap((j) => j.skill_ids))] } },
      select: { id: true, name: true, name_am: true },
    });
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));
    const skill = new Map(skillNames.map((k) => [k.id, k]));
    const applied = new Map(mine.map((m) => [m.job_id, m.status]));
    return jobs
      .map((j) => ({
        id: j.id,
        title: j.title,
        description: j.description,
        location: j.location,
        employment_type: j.employment_type,
        closes_on: j.closes_on,
        employer: orgName.get(j.org_id) ?? null,
        skills: j.skill_ids.map((id) => ({
          id,
          name: skill.get(id)?.name ?? null,
          name_am: skill.get(id)?.name_am ?? null,
          mastered: have.has(id),
        })),
        match: Math.round(jobMatch(j.skill_ids, have) * 100),
        application: applied.get(j.id) ?? null,
      }))
      .sort((a, b) => b.match - a.match);
  }

  /**
   * Applying shares, with this employer only: the learner's name and email, their badges and
   * certificates, and their message. Learners under 18 can't apply.
   */
  async apply(
    userId: string,
    jobId: string,
    dto: { message?: string; consent: boolean },
  ) {
    if (!dto.consent)
      throw new BadRequestException(
        'Agree to share your details with the employer to apply',
      );
    const job = await this.prisma.jobPosting.findUnique({
      where: { id: jobId },
    });
    if (!job || job.status !== 'open')
      throw new NotFoundException('Job not found');
    if (
      job.closes_on &&
      job.closes_on < new Date(new Date().toISOString().slice(0, 10))
    )
      throw new ConflictException('This job has closed');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        first_name: true,
        last_name: true,
        email: true,
        age_status: true,
      },
    });
    if (!user) throw new NotFoundException('Account not found');
    if (isMinor(user.age_status))
      throw new ForbiddenException('Jobs are for learners aged 18 and over');
    const [badges, certs] = await Promise.all([
      this.prisma.badge.findMany({
        where: { user_id: userId, revoked_at: null },
        select: {
          number: true,
          title: true,
          score_percent: true,
          supervised_by: true,
        },
      }),
      this.prisma.certificate.findMany({
        where: { user_id: userId, revoked_at: null },
        select: { certificate_number: true, course_title: true },
      }),
    ]);
    const shared = {
      name: `${user.first_name || ''} ${user.last_name || ''}`.trim() || null,
      email: user.email,
      badges,
      certificates: certs.map((c) => ({
        number: c.certificate_number,
        title: c.course_title,
      })),
    };
    const existing = await this.prisma.jobApplication.findUnique({
      where: { job_id_user_id: { job_id: jobId, user_id: userId } },
    });
    if (existing && existing.status !== 'withdrawn')
      throw new ConflictException('You have already applied');
    const data = {
      message: dto.message?.trim().slice(0, 2000) || null,
      shared: shared as unknown as Prisma.InputJsonValue,
      status: 'submitted',
    };
    const row = existing
      ? await this.prisma.jobApplication.update({
          where: { id: existing.id },
          data,
        })
      : await this.prisma.jobApplication.create({
          data: { job_id: jobId, user_id: userId, ...data },
        });
    return { id: row.id, status: row.status };
  }

  async withdraw(userId: string, jobId: string) {
    const a = await this.prisma.jobApplication.findUnique({
      where: { job_id_user_id: { job_id: jobId, user_id: userId } },
    });
    if (!a) throw new NotFoundException('Application not found');
    // What was shared is removed when the learner withdraws
    await this.prisma.jobApplication.update({
      where: { id: a.id },
      data: { status: 'withdrawn', shared: {}, message: null },
    });
    return { withdrawn: true };
  }

  // ── Supervised mock exams ─────────────────────────────────────────────────

  async createSupervision(
    userId: string,
    orgId: string,
    dto: { blueprint_id: string; opens_at: string; closes_at: string },
  ) {
    await this.assertOrgAdmin(orgId, userId);
    const bp = await this.prisma.examBlueprint.findFirst({
      where: { id: dto.blueprint_id, status: 'published' },
    });
    if (!bp) throw new NotFoundException('Exam not found');
    const opens = new Date(dto.opens_at);
    const closes = new Date(dto.closes_at);
    if (!(closes > opens))
      throw new BadRequestException('The window must close after it opens');
    if (closes.getTime() - opens.getTime() > 14 * 86_400_000)
      throw new BadRequestException('A window can be at most 14 days');
    for (let i = 0; i < 5; i++) {
      try {
        return await this.prisma.examSupervision.create({
          data: {
            org_id: orgId,
            blueprint_id: bp.id,
            code: joinCode(8),
            opens_at: opens,
            closes_at: closes,
            created_by: userId,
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
    throw new ConflictException('Could not make a code; try again');
  }

  async supervisions(userId: string, orgId: string) {
    await this.assertOrgAdmin(orgId, userId);
    const rows = await this.prisma.examSupervision.findMany({
      where: { org_id: orgId },
      orderBy: { opens_at: 'desc' },
    });
    const counts = await this.prisma.examAttempt.groupBy({
      by: ['supervision_id'],
      where: { supervision_id: { in: rows.map((r) => r.id) } },
      _count: { _all: true },
    });
    const n = new Map(counts.map((c) => [c.supervision_id, c._count._all]));
    return rows.map((r) => ({ ...r, sittings: n.get(r.id) ?? 0 }));
  }
}
