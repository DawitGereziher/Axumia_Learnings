import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { frontendUrl } from '../config/frontend-url';
import { isMinor } from '../leaderboard/scoring';
import { OB_CONTEXT } from '../certificates/open-badge';
import { CredentialSignerService } from '../certificates/credential-signer.service';
import {
  generateCertificateNumber,
  normaliseCertificateNumber,
} from '../certificates/certificate-number';
import {
  badgeJwtPayload,
  buildBadgeCredential,
  validHandle,
} from './badge-credential';

const fullName = (u: { first_name: string | null; last_name: string | null }) =>
  `${u.first_name || ''} ${u.last_name || ''}`.trim();

/** Public name on a profile: first name and the initial of the last. */
const publicName = (u: {
  first_name: string | null;
  last_name: string | null;
}) =>
  [u.first_name, u.last_name ? `${u.last_name[0]}.` : null]
    .filter(Boolean)
    .join(' ') || null;

/**
 * Skill and exam badges as signed Open Badges 3.0 credentials, and learners' public skills
 * profiles (phase F, docs/CREDENTIALS.md).
 */
@Injectable()
export class CredentialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly signer: CredentialSignerService,
    private readonly config: ConfigService,
  ) {}

  private get apiBase() {
    return (
      this.config.get<string>('API_PUBLIC_URL') ||
      `http://localhost:${this.config.get<string>('PORT') || 3000}`
    ).replace(/\/+$/, '');
  }
  private get webBase() {
    return frontendUrl(this.config.get<string>('FRONTEND_URL'));
  }
  private get issuerName() {
    return (
      this.config.get<string>('CREDENTIAL_ISSUER_NAME') || 'Axumia Learnings'
    );
  }

  // ── Badges ────────────────────────────────────────────────────────────────

  /** Mastered, active skills with their details. */
  private async masteredSkills(userId: string) {
    const rows = await this.prisma.skillMastery.findMany({
      where: { user_id: userId, mastered_at: { not: null } },
      select: { skill_id: true, mastered_at: true },
    });
    const skills = await this.prisma.skill.findMany({
      where: { id: { in: rows.map((r) => r.skill_id) }, is_active: true },
      select: {
        id: true,
        name: true,
        name_am: true,
        description: true,
        subject: true,
      },
    });
    const byId = new Map(skills.map((k) => [k.id, k]));
    return rows
      .filter((r) => byId.has(r.skill_id))
      .map((r) => ({
        skill_id: r.skill_id,
        mastered_at: r.mastered_at,
        skill: byId.get(r.skill_id)!,
      }));
  }

  /** What the learner can claim now: mastered skills and passed mock exams, without a badge yet. */
  async available(userId: string) {
    const [mastered, have, attempts] = await Promise.all([
      this.masteredSkills(userId),
      this.prisma.badge.findMany({
        where: { user_id: userId },
        select: {
          kind: true,
          skill_id: true,
          blueprint_id: true,
          score_percent: true,
        },
      }),
      this.prisma.examAttempt.findMany({
        where: {
          user_id: userId,
          status: { in: ['submitted', 'expired'] },
          percent: { not: null },
        },
        include: {
          blueprint: {
            select: {
              id: true,
              title: true,
              title_am: true,
              pass_percent: true,
            },
          },
        },
        orderBy: { percent: 'desc' },
      }),
    ]);
    const haveSkill = new Set(
      have.filter((b) => b.kind === 'skill').map((b) => b.skill_id),
    );
    const examBadge = new Map(
      have
        .filter((b) => b.kind === 'exam')
        .map((b) => [b.blueprint_id, b.score_percent ?? 0]),
    );
    const best = new Map<string, (typeof attempts)[number]>();
    for (const a of attempts) {
      if (a.percent! < a.blueprint.pass_percent) continue;
      const cur = best.get(a.blueprint_id);
      // A supervised pass beats a better unsupervised one: it is the stronger evidence
      if (
        !cur ||
        (a.supervision_id && !cur.supervision_id) ||
        (!!a.supervision_id === !!cur.supervision_id &&
          a.percent! > cur.percent!)
      ) {
        best.set(a.blueprint_id, a);
      }
    }
    return {
      skills: mastered
        .filter((m) => !haveSkill.has(m.skill_id))
        .map((m) => ({
          skill_id: m.skill_id,
          name: m.skill.name,
          name_am: m.skill.name_am,
          mastered_at: m.mastered_at,
        })),
      exams: [...best.values()]
        .filter(
          (a) =>
            !examBadge.has(a.blueprint_id) ||
            a.percent! > examBadge.get(a.blueprint_id)!,
        )
        .map((a) => ({
          blueprint_id: a.blueprint_id,
          attempt_id: a.id,
          title: a.blueprint.title,
          title_am: a.blueprint.title_am,
          percent: a.percent,
          supervised: !!a.supervision_id,
          upgrade: examBadge.has(a.blueprint_id),
        })),
    };
  }

  async claim(
    userId: string,
    dto: { skill_id?: string; blueprint_id?: string },
  ) {
    if (!!dto.skill_id === !!dto.blueprint_id)
      throw new BadRequestException('Name one skill or one exam');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, first_name: true, last_name: true },
    });
    if (!user) throw new NotFoundException('Account not found');
    const recipientName = fullName(user) || user.email.split('@')[0];

    let data: {
      kind: 'skill' | 'exam';
      key: string;
      title: string;
      description: string;
      criteria: string;
      score?: number;
      supervisedBy?: string | null;
      attemptId?: string;
    };
    if (dto.skill_id) {
      const m = (await this.masteredSkills(userId)).find(
        (x) => x.skill_id === dto.skill_id,
      );
      if (!m) throw new ConflictException('This skill is not mastered yet');
      data = {
        kind: 'skill',
        key: m.skill_id,
        title: `Skill: ${m.skill.name}`,
        description:
          m.skill.description ||
          `Mastery of “${m.skill.name}” on ${this.issuerName}.`,
        criteria:
          'Answered enough questions on this skill, across practice, review, quizzes and mock exams, for the knowledge-tracing model to put the chance the learner knows it at 95% or more.',
      };
    } else {
      const avail = await this.available(userId);
      const e = avail.exams.find((x) => x.blueprint_id === dto.blueprint_id);
      if (!e)
        throw new ConflictException(
          'There is no passed sitting of this exam to badge',
        );
      const attempt = await this.prisma.examAttempt.findUnique({
        where: { id: e.attempt_id },
        include: { blueprint: true },
      });
      const sup = attempt!.supervision_id
        ? await this.prisma.examSupervision.findUnique({
            where: { id: attempt!.supervision_id },
          })
        : null;
      const org = sup
        ? await this.prisma.organisation.findUnique({
            where: { id: sup.org_id },
            select: { name: true },
          })
        : null;
      data = {
        kind: 'exam',
        key: attempt!.blueprint_id,
        title: `Passed: ${attempt!.blueprint.title}`,
        description: `A pass in the ${attempt!.blueprint.title} on ${this.issuerName}: ${attempt!.blueprint.question_count} questions in ${attempt!.blueprint.duration_min} minutes.`,
        criteria: `Scored at least ${attempt!.blueprint.pass_percent}% in a timed sitting.${attempt!.blueprint.format_note ? ` ${attempt!.blueprint.format_note}` : ''}`,
        score: attempt!.percent!,
        supervisedBy: org?.name ?? null,
        attemptId: attempt!.id,
      };
    }

    const existing = await this.prisma.badge.findFirst({
      where: {
        user_id: userId,
        kind: data.kind,
        ...(data.kind === 'skill'
          ? { skill_id: data.key }
          : { blueprint_id: data.key }),
      },
    });
    if (existing && data.kind === 'skill') return this.present(existing);

    const number = existing?.number ?? generateCertificateNumber();
    const credentialId = randomUUID();
    const issuedAt = new Date();
    const credential = buildBadgeCredential({
      credentialId,
      number,
      kind: data.kind,
      issuedAt,
      apiBaseUrl: this.apiBase,
      webBaseUrl: this.webBase,
      issuerName: this.issuerName,
      recipientName,
      recipientEmail: user.email,
      achievementKey: data.key,
      title: data.title,
      description: data.description,
      criteria: data.criteria,
      scorePercent: data.score,
      supervisedBy: data.supervisedBy,
    });
    const jwt = this.signer.sign(badgeJwtPayload(credential));
    const row = {
      title: data.title.slice(0, 200),
      description: data.description.slice(0, 1000),
      score_percent: data.score ?? null,
      supervised_by: data.supervisedBy ?? null,
      exam_attempt_id: data.attemptId ?? null,
      recipient_name: recipientName.slice(0, 200),
      credential_id: credentialId,
      credential_jwt: jwt,
      issued_at: issuedAt,
      revoked_at: null,
      revocation_reason: null,
    };
    // A better exam result re-issues the same badge number with a new credential
    const saved = existing
      ? await this.prisma.badge.update({
          where: { id: existing.id },
          data: row,
        })
      : await this.prisma.badge.create({
          data: {
            ...row,
            number,
            user_id: userId,
            kind: data.kind,
            skill_id: data.kind === 'skill' ? data.key : null,
            blueprint_id: data.kind === 'exam' ? data.key : null,
          },
        });
    return this.present(saved);
  }

  private present(b: Prisma.BadgeGetPayload<object>) {
    return {
      id: b.id,
      number: b.number,
      kind: b.kind,
      title: b.title,
      description: b.description,
      score_percent: b.score_percent,
      supervised_by: b.supervised_by,
      issued_at: b.issued_at,
      revoked_at: b.revoked_at,
      verify_url: `${this.webBase}/verify/badge/${b.number}`,
      credential_url: `${this.apiBase}/api/credentials/badges/${b.number}/credential`,
    };
  }

  async mine(userId: string) {
    const rows = await this.prisma.badge.findMany({
      where: { user_id: userId },
      orderBy: { issued_at: 'desc' },
    });
    return rows.map((b) => this.present(b));
  }

  private async byNumber(number: string) {
    const b = await this.prisma.badge.findUnique({
      where: { number: normaliseCertificateNumber(number) },
    });
    if (!b) throw new NotFoundException('Badge not found');
    return b;
  }

  /** Public: anyone with the number can check a badge. */
  async verify(number: string) {
    const b = await this.byNumber(number);
    const signature = this.signer.verify(b.credential_jwt) !== null;
    return {
      number: b.number,
      kind: b.kind,
      status: b.revoked_at ? 'revoked' : 'valid',
      valid: !b.revoked_at && signature,
      signature_valid: signature,
      title: b.title,
      description: b.description,
      recipient_name: b.recipient_name,
      score_percent: b.score_percent,
      supervised_by: b.supervised_by,
      issued_at: b.issued_at,
      revoked_at: b.revoked_at,
      revocation_reason: b.revocation_reason,
      issuer_name: this.issuerName,
      credential_url: `${this.apiBase}/api/credentials/badges/${b.number}/credential`,
    };
  }

  async credential(number: string) {
    const b = await this.byNumber(number);
    return {
      jwt: b.credential_jwt,
      credential: this.signer.verify(b.credential_jwt),
    };
  }

  async revoke(number: string, reason: string) {
    const b = await this.byNumber(number);
    await this.prisma.badge.update({
      where: { id: b.id },
      data: { revoked_at: new Date(), revocation_reason: reason.slice(0, 300) },
    });
    return { revoked: true };
  }

  /** The Open Badges Achievement behind a skill or exam badge (public). */
  async achievement(kind: string, id: string) {
    const issuer = {
      id: `${this.apiBase}/api/credentials/issuer`,
      type: ['Profile'],
      name: this.issuerName,
    };
    const base = {
      '@context': OB_CONTEXT,
      id: `${this.apiBase}/api/credentials/achievements/${kind}/${id}`,
      type: ['Achievement'],
      creator: issuer,
    };
    if (kind === 'skill') {
      const k = await this.prisma.skill.findUnique({ where: { id } });
      if (!k) throw new NotFoundException('Achievement not found');
      return {
        ...base,
        achievementType: 'Competency',
        name: k.name,
        description: k.description || `Mastery of “${k.name}”.`,
        criteria: {
          narrative:
            'The knowledge-tracing model puts the chance the learner knows this skill at 95% or more.',
        },
      };
    }
    if (kind === 'exam') {
      const b = await this.prisma.examBlueprint.findUnique({ where: { id } });
      if (!b) throw new NotFoundException('Achievement not found');
      return {
        ...base,
        achievementType: 'Assessment',
        name: b.title,
        description: `${b.question_count} questions in ${b.duration_min} minutes.`,
        criteria: {
          narrative: `Scored at least ${b.pass_percent}% in a timed sitting.`,
        },
      };
    }
    throw new NotFoundException('Achievement not found');
  }

  // ── Skills profile ────────────────────────────────────────────────────────

  async profile(userId: string) {
    const [p, user] = await Promise.all([
      this.prisma.skillsProfile.findUnique({ where: { user_id: userId } }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { age_status: true },
      }),
    ]);
    return {
      handle: p?.handle ?? null,
      is_public: p?.is_public ?? false,
      headline: p?.headline ?? null,
      show_exam_scores: p?.show_exam_scores ?? true,
      can_be_public: !isMinor(user?.age_status),
      url: p?.handle ? `${this.webBase}/p/${p.handle}` : null,
    };
  }

  async saveProfile(
    userId: string,
    dto: {
      handle?: string;
      is_public?: boolean;
      headline?: string | null;
      show_exam_scores?: boolean;
    },
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { age_status: true },
    });
    if (dto.is_public && isMinor(user?.age_status)) {
      throw new ForbiddenException(
        'Profiles of learners under 18 stay private',
      );
    }
    const current = await this.prisma.skillsProfile.findUnique({
      where: { user_id: userId },
    });
    const handle = (dto.handle ?? current?.handle ?? '').trim().toLowerCase();
    if (!validHandle(handle)) {
      throw new BadRequestException(
        'Use 3 to 40 lower-case letters, digits or hyphens for your profile address',
      );
    }
    try {
      await this.prisma.skillsProfile.upsert({
        where: { user_id: userId },
        create: {
          user_id: userId,
          handle,
          is_public: dto.is_public ?? false,
          headline: dto.headline ?? null,
          show_exam_scores: dto.show_exam_scores ?? true,
        },
        update: {
          handle,
          is_public: dto.is_public,
          headline: dto.headline,
          show_exam_scores: dto.show_exam_scores,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('That profile address is taken');
      }
      throw err;
    }
    return this.profile(userId);
  }

  /** Public profile, by handle, only when its owner turned it on (never for under-18s). */
  async publicProfile(handle: string) {
    const p = await this.prisma.skillsProfile.findUnique({
      where: { handle: handle.toLowerCase() },
    });
    if (!p?.is_public) throw new NotFoundException('Profile not found');
    const user = await this.prisma.user.findUnique({
      where: { id: p.user_id },
      select: {
        first_name: true,
        last_name: true,
        age_status: true,
        status: true,
      },
    });
    if (!user || user.status !== 'active' || isMinor(user.age_status))
      throw new NotFoundException('Profile not found');
    return this.profileData(p.user_id, {
      handle: p.handle,
      headline: p.headline,
      showExam: p.show_exam_scores,
      name: publicName(user),
    });
  }

  /** What a profile shows: badges, certificates and mastered skills by subject. */
  async profileData(
    userId: string,
    opts: {
      handle: string | null;
      headline: string | null;
      showExam: boolean;
      name: string | null;
    },
  ) {
    const [badges, certs, mastered] = await Promise.all([
      this.prisma.badge.findMany({
        where: { user_id: userId, revoked_at: null },
        orderBy: { issued_at: 'desc' },
      }),
      this.prisma.certificate.findMany({
        where: { user_id: userId, revoked_at: null },
        select: {
          certificate_number: true,
          course_title: true,
          issued_at: true,
        },
        orderBy: { issued_at: 'desc' },
      }),
      this.masteredSkills(userId),
    ]);
    const bySubject: Record<string, number> = {};
    for (const m of mastered) {
      const s = m.skill.subject ?? 'other';
      bySubject[s] = (bySubject[s] ?? 0) + 1;
    }
    return {
      handle: opts.handle,
      name: opts.name,
      headline: opts.headline,
      badges: badges
        .filter((b) => opts.showExam || b.kind !== 'exam')
        .map((b) => ({
          number: b.number,
          kind: b.kind,
          title: b.title,
          score_percent: opts.showExam ? b.score_percent : null,
          supervised_by: b.supervised_by,
          issued_at: b.issued_at,
        })),
      certificates: certs.map((c) => ({
        number: c.certificate_number,
        title: c.course_title,
        issued_at: c.issued_at,
      })),
      mastered_by_subject: bySubject,
    };
  }
}
