import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { LearningEventsService } from '../integrations/learning-events.service';
import { PrismaService } from '../prisma/prisma.service';
import { CourseVersionsService } from '../learning/course-versions.service';
import { LearningGateService } from '../learning/learning-gate.service';
import { CredentialSignerService } from './credential-signer.service';
import {
  generateCertificateNumber,
  normaliseCertificateNumber,
} from './certificate-number';
import {
  buildOpenBadgeCredential,
  credentialJwtPayload,
  issuerProfile,
} from './open-badge';
import { buildCertificatePdf } from './certificate-pdf';
import { frontendUrl } from '../config/frontend-url';

/** Watch rules for video lessons longer than a minute (kept from before phase 4). */
const MIN_WATCH_PCT = 70;
const MIN_CUMULATIVE_VIDEO_S = 300;
/** Pace rule: at least this long per required lesson between enrolling and claiming. */
const MIN_SECONDS_PER_LESSON = 120;

export const REVOCATION = { REFUNDED: 'refunded' } as const;

type CertificateRow = Prisma.CertificateGetPayload<object>;

export interface Eligibility {
  eligible: boolean;
  reasons: string[];
}

const fullName = (u: { first_name: string | null; last_name: string | null }) =>
  `${u.first_name || ''} ${u.last_name || ''}`.trim();

/**
 * Certificates of completion (phase 4, L-04).
 *
 * - Reading never creates: GET only reports; POST claims.
 * - Eligibility follows the course version the learner is pinned to, so a lesson added later
 *   cannot take away a certificate, and gating quizzes must be passed.
 * - What is certified (name, course title, version) is frozen at issue.
 * - Each certificate carries an Open Badges 3.0 credential signed as a VC-JWT, so anyone can
 *   check it offline against the issuer's published key, and it can be revoked (refunds, admin).
 */
@Injectable()
export class CertificatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly versions: CourseVersionsService,
    private readonly gate: LearningGateService,
    private readonly signer: CredentialSignerService,
    private readonly config: ConfigService,
    private readonly events: LearningEventsService,
  ) {}

  // ── URLs and issuer ─────────────────────────────────────────────────────────

  private get apiBase(): string {
    return (
      this.config.get<string>('API_PUBLIC_URL') ||
      `http://localhost:${this.config.get<string>('PORT') || 3000}`
    ).replace(/\/+$/, '');
  }

  private get webBase(): string {
    return frontendUrl(this.config.get<string>('FRONTEND_URL'));
  }

  get issuerName(): string {
    return (
      this.config.get<string>('CREDENTIAL_ISSUER_NAME') || 'Axumia Learnings'
    );
  }

  issuer() {
    return issuerProfile(this.apiBase, this.webBase, this.issuerName);
  }

  jwks() {
    return { keys: [this.signer.jwk] };
  }

  private verifyUrl(number: string) {
    return `${this.webBase}/verify/certificate/${number}`;
  }

  // ── Eligibility ─────────────────────────────────────────────────────────────

  private async loadPurchase(userId: string, courseId: string) {
    const purchase = await this.prisma.coursePurchase.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
      include: {
        user: { select: { email: true, first_name: true, last_name: true } },
        course: {
          select: {
            id: true,
            title: true,
            description: true,
            instructor: {
              select: {
                user: { select: { first_name: true, last_name: true } },
              },
            },
          },
        },
      },
    });
    if (!purchase || purchase.access_revoked_at) return null;
    return purchase;
  }

  private async checkEligibility(
    userId: string,
    purchase: NonNullable<
      Awaited<ReturnType<CertificatesService['loadPurchase']>>
    >,
    options: { skipPaceCheck?: boolean },
  ): Promise<Eligibility> {
    const reasons: string[] = [];
    const { required } = await this.versions.requirementsFor(purchase);
    if (required.length === 0) {
      return {
        eligible: false,
        reasons: ['This course has no published lessons yet.'],
      };
    }
    const [lessons, progress, unpassed] = await Promise.all([
      this.prisma.courseLesson.findMany({
        where: { id: { in: required } },
        select: {
          id: true,
          title: true,
          duration_s: true,
          requires_progress: true,
        },
      }),
      this.prisma.lessonProgress.findMany({
        where: { purchase_id: purchase.id, lesson_id: { in: required } },
        select: {
          lesson_id: true,
          completed: true,
          watched_s: true,
          min_watch_pct: true,
        },
      }),
      this.gate.unpassedGatingQuizzes(userId, required),
    ]);
    const byLesson = new Map(progress.map((p) => [p.lesson_id, p]));

    let expectedVideo = 0;
    let watchedVideo = 0;
    for (const lesson of lessons) {
      const p = byLesson.get(lesson.id);
      if (!p?.completed) {
        reasons.push(`Lesson "${lesson.title}" is not complete.`);
        continue;
      }
      if (
        lesson.duration_s &&
        lesson.duration_s > 60 &&
        lesson.requires_progress !== false
      ) {
        expectedVideo += lesson.duration_s;
        watchedVideo += Math.min(p.watched_s || 0, lesson.duration_s);
        const pct = p.min_watch_pct || 0;
        if (
          pct < MIN_WATCH_PCT &&
          (p.watched_s || 0) < lesson.duration_s * (MIN_WATCH_PCT / 100)
        ) {
          reasons.push(
            `Lesson "${lesson.title}" needs at least ${MIN_WATCH_PCT}% watched.`,
          );
        }
      }
    }
    if (expectedVideo > MIN_CUMULATIVE_VIDEO_S) {
      const pct = (watchedVideo / expectedVideo) * 100;
      if (pct < MIN_WATCH_PCT) {
        reasons.push(
          `Watch time across the course is ${Math.floor(pct)}%, and ${MIN_WATCH_PCT}% is needed.`,
        );
      }
    }
    for (const quiz of unpassed)
      reasons.push(`Quiz "${quiz.title}" must be passed.`);

    if (!options.skipPaceCheck) {
      const minMs = required.length * MIN_SECONDS_PER_LESSON * 1000;
      if (Date.now() - purchase.created_at.getTime() < minMs) {
        reasons.push(
          'The course was completed too quickly. Please review the material.',
        );
      }
    }
    return { eligible: reasons.length === 0, reasons };
  }

  // ── Learner routes ──────────────────────────────────────────────────────────

  /** Read only: the learner's certificate for the course, or what is still missing. */
  async getStatus(
    userId: string,
    courseId: string,
    options: { skipPaceCheck?: boolean } = {},
  ) {
    const purchase = await this.loadPurchase(userId, courseId);
    if (!purchase)
      throw new ForbiddenException('You are not enrolled in this course');
    const cert = await this.prisma.certificate.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
    });
    if (cert && !cert.revoked_at) {
      return { status: 'issued' as const, certificate: this.present(cert) };
    }
    const eligibility = await this.checkEligibility(userId, purchase, options);
    return {
      status: eligibility.eligible
        ? ('eligible' as const)
        : ('not_eligible' as const),
      reasons: eligibility.reasons,
      certificate: cert ? this.present(cert) : null,
    };
  }

  /** Issues the certificate, or returns the one already issued. */
  async claim(
    userId: string,
    courseId: string,
    options: { skipPaceCheck?: boolean } = {},
  ) {
    const purchase = await this.loadPurchase(userId, courseId);
    if (!purchase) {
      throw new ForbiddenException(
        'You must be enrolled in this course to claim a certificate',
      );
    }
    const existing = await this.prisma.certificate.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
    });
    if (existing && !existing.revoked_at) {
      // Certificates from before phase 4 get their signed credential the first time they are claimed
      return this.present(
        existing.credential_jwt
          ? existing
          : await this.sign(existing, purchase),
      );
    }
    if (
      existing?.revoked_at &&
      existing.revocation_reason !== REVOCATION.REFUNDED
    ) {
      throw new ForbiddenException({
        message: 'This certificate was revoked. Please contact support.',
        code: 'CERTIFICATE_REVOKED',
      });
    }

    const eligibility = await this.checkEligibility(userId, purchase, options);
    if (!eligibility.eligible) {
      throw new ForbiddenException({
        message: eligibility.reasons[0],
        code: 'CERTIFICATE_NOT_ELIGIBLE',
        reasons: eligibility.reasons,
      });
    }

    const recipientName =
      fullName(purchase.user) || purchase.user.email.split('@')[0];
    if (existing) {
      // Refunded, then bought and completed again: the same certificate comes back
      const reinstated = await this.prisma.certificate.update({
        where: { id: existing.id },
        data: {
          revoked_at: null,
          revocation_reason: null,
          revoked_by: null,
          recipient_name: existing.recipient_name ?? recipientName,
          course_title: existing.course_title ?? purchase.course.title,
          course_version: purchase.course_version,
        },
      });
      return this.present(await this.sign(reinstated, purchase));
    }

    let created: CertificateRow | null = null;
    for (let attempt = 0; attempt < 3 && !created; attempt++) {
      try {
        created = await this.prisma.certificate.create({
          data: {
            certificate_number: generateCertificateNumber(),
            credential_id: randomUUID(),
            user_id: userId,
            course_id: courseId,
            recipient_name: recipientName,
            course_title: purchase.course.title,
            course_version: purchase.course_version,
          },
        });
      } catch (e) {
        if (
          !(e instanceof Prisma.PrismaClientKnownRequestError) ||
          e.code !== 'P2002'
        )
          throw e;
        // Either another claim for this course won the race, or the random number collided
        const winner = await this.prisma.certificate.findUnique({
          where: {
            user_id_course_id: { user_id: userId, course_id: courseId },
          },
        });
        if (winner) {
          return this.present(
            winner.credential_jwt ? winner : await this.sign(winner, purchase),
          );
        }
      }
    }
    if (!created) throw new Error('Could not allocate a certificate number');
    const signed = await this.sign(created, purchase);
    await this.events.certificateEarned({
      userId,
      courseId,
      certificateNumber: signed.certificate_number,
    });
    return this.present(signed);
  }

  async listMine(userId: string) {
    const certs = await this.prisma.certificate.findMany({
      where: { user_id: userId },
      orderBy: { issued_at: 'desc' },
    });
    return certs.map((c) => this.present(c));
  }

  async assertOwner(userId: string, number: string): Promise<void> {
    const cert = await this.findByNumber(number);
    if (!cert || cert.user_id !== userId)
      throw new NotFoundException('Certificate not found');
  }

  /** The PDF, for the owner only. */
  async pdfForOwner(userId: string, number: string) {
    const cert = await this.findByNumber(number);
    if (!cert || cert.user_id !== userId)
      throw new NotFoundException('Certificate not found');
    const details = await this.details(cert);
    const buffer = await buildCertificatePdf({
      issuerName: this.issuerName,
      studentName: details.recipientName,
      courseTitle: details.courseTitle,
      courseVersion: cert.course_version,
      instructorName: details.instructorName,
      certificateNumber: cert.certificate_number,
      dateStr: cert.issued_at.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: 'UTC',
      }),
      verifyUrl: this.verifyUrl(cert.certificate_number),
      revoked: Boolean(cert.revoked_at),
    });
    return { buffer, filename: `${cert.certificate_number}.pdf` };
  }

  // ── Public routes ───────────────────────────────────────────────────────────

  async verify(number: string) {
    const cert = await this.findByNumber(number);
    if (!cert) throw new NotFoundException('Certificate not found');
    const details = await this.details(cert);
    const signatureValid = cert.credential_jwt
      ? this.signer.verify(cert.credential_jwt) !== null
      : null;
    const revoked = Boolean(cert.revoked_at);
    return {
      certificate_number: cert.certificate_number,
      status: revoked ? 'revoked' : 'valid',
      valid: !revoked && signatureValid !== false,
      issued_at: cert.issued_at,
      revoked_at: cert.revoked_at,
      revocation_reason: cert.revocation_reason,
      student_name: details.recipientName,
      course_title: details.courseTitle,
      course_version: cert.course_version,
      instructor_name: details.instructorName,
      issuer_name: this.issuerName,
      signature_valid: signatureValid,
      credential_url: cert.credential_jwt
        ? `${this.apiBase}/api/certificates/${cert.certificate_number}/credential`
        : null,
    };
  }

  /** The signed Open Badges credential: the compact JWT, or its decoded JSON. */
  async credential(number: string) {
    const cert = await this.findByNumber(number);
    if (!cert?.credential_jwt)
      throw new NotFoundException('Credential not found');
    const payload = this.signer.verify(cert.credential_jwt);
    return {
      jwt: cert.credential_jwt,
      credential: payload,
      revoked: Boolean(cert.revoked_at),
    };
  }

  // ── Admin ───────────────────────────────────────────────────────────────────

  async revoke(adminId: string, number: string, reason: string) {
    const trimmed = (reason || '').trim();
    if (trimmed.length < 3)
      throw new BadRequestException('A reason is required');
    const cert = await this.findByNumber(number);
    if (!cert) throw new NotFoundException('Certificate not found');
    if (cert.revoked_at) return this.present(cert);
    const updated = await this.prisma.certificate.update({
      where: { id: cert.id },
      data: {
        revoked_at: new Date(),
        revocation_reason: `admin: ${trimmed.slice(0, 480)}`,
        revoked_by: adminId,
      },
    });
    return this.present(updated);
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private findByNumber(number: string) {
    const normalised = normaliseCertificateNumber(String(number || ''));
    if (normalised.length > 64) return Promise.resolve(null);
    return this.prisma.certificate.findUnique({
      where: { certificate_number: normalised },
    });
  }

  /** Frozen fields, with a fallback for certificates issued before phase 4. */
  private async details(cert: CertificateRow) {
    const [user, course] = await Promise.all([
      cert.recipient_name
        ? null
        : this.prisma.user.findUnique({
            where: { id: cert.user_id },
            select: { first_name: true, last_name: true },
          }),
      this.prisma.course.findUnique({
        where: { id: cert.course_id },
        select: {
          title: true,
          instructor: {
            select: { user: { select: { first_name: true, last_name: true } } },
          },
        },
      }),
    ]);
    return {
      recipientName:
        cert.recipient_name || (user ? fullName(user) : '') || 'Learner',
      courseTitle: cert.course_title || course?.title || 'Course',
      instructorName:
        (course && fullName(course.instructor.user)) ||
        `${this.issuerName} instructor`,
    };
  }

  private async sign(
    cert: CertificateRow,
    purchase: NonNullable<
      Awaited<ReturnType<CertificatesService['loadPurchase']>>
    >,
  ): Promise<CertificateRow> {
    const credentialId = cert.credential_id ?? randomUUID();
    const credential = buildOpenBadgeCredential({
      credentialId,
      certificateNumber: cert.certificate_number,
      issuedAt: cert.issued_at,
      apiBaseUrl: this.apiBase,
      webBaseUrl: this.webBase,
      issuerName: this.issuerName,
      recipientName:
        cert.recipient_name || fullName(purchase.user) || 'Learner',
      recipientEmail: purchase.user.email,
      courseId: cert.course_id,
      courseTitle: cert.course_title || purchase.course.title,
      courseDescription: purchase.course.description,
      courseVersion: cert.course_version,
      instructorName:
        fullName(purchase.course.instructor.user) ||
        `${this.issuerName} instructor`,
    });
    const jwt = this.signer.sign(credentialJwtPayload(credential));
    return this.prisma.certificate.update({
      where: { id: cert.id },
      data: {
        credential_id: credentialId,
        credential_jwt: jwt,
        recipient_name:
          cert.recipient_name || credential.credentialSubject.name,
        course_title:
          cert.course_title || credential.credentialSubject.achievement.name,
      },
    });
  }

  private present(cert: CertificateRow) {
    return {
      id: cert.id,
      certificate_number: cert.certificate_number,
      course_id: cert.course_id,
      course_title: cert.course_title,
      course_version: cert.course_version,
      student_name: cert.recipient_name,
      issued_at: cert.issued_at,
      status: cert.revoked_at ? 'revoked' : 'valid',
      revoked_at: cert.revoked_at,
      revocation_reason: cert.revocation_reason,
      verification_url: this.verifyUrl(cert.certificate_number),
      issuer_name: this.issuerName,
      // Adds the certificate to the learner's LinkedIn profile, pointing back to our verify page
      linkedin_url: cert.revoked_at
        ? null
        : linkedInAddUrl({
            name: cert.course_title ?? 'Course certificate',
            organization: this.issuerName,
            issuedAt: cert.issued_at,
            url: this.verifyUrl(cert.certificate_number),
            id: cert.certificate_number,
          }),
      download_url: `/api/certificates/${cert.certificate_number}/download`,
      credential_url: cert.credential_jwt
        ? `/api/certificates/${cert.certificate_number}/credential`
        : null,
    };
  }
}

/** LinkedIn's "Add licence or certification" link, filled in for one certificate (part 20). */
export function linkedInAddUrl(c: {
  name: string;
  organization: string;
  issuedAt: Date;
  url: string;
  id: string;
}): string {
  const q = new URLSearchParams({
    startTask: 'CERTIFICATION_NAME',
    name: c.name,
    organizationName: c.organization,
    issueYear: String(c.issuedAt.getUTCFullYear()),
    issueMonth: String(c.issuedAt.getUTCMonth() + 1),
    certUrl: c.url,
    certId: c.id,
  });
  return `https://www.linkedin.com/profile/add?${q.toString()}`;
}
