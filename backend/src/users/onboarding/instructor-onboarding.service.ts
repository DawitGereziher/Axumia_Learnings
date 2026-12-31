import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export type OnboardingStepId =
  'profile' | 'photo' | 'identity' | 'teach' | 'payout';

export interface OnboardingStep {
  id: OnboardingStepId;
  done: boolean;
  /** Not needed to start teaching */
  optional?: boolean;
  /** identity: pending (not sent), submitted (in review), approved, rejected */
  status?: string;
  /** identity: what the reviewer asked to fix */
  reason?: string | null;
  /** Path inside the web app where the step is done */
  href: string;
}

/** A bio this long says enough for learners to choose (about two sentences). */
export const MIN_BIO_LENGTH = 80;

/**
 * The instructor's way from sign-up to teaching, as a checklist (platform checklist part 13).
 * Each step is read from what they have done, so it never drifts from the real state.
 */
@Injectable()
export class InstructorOnboardingService {
  constructor(private readonly prisma: PrismaService) {}

  async forUser(userId: string) {
    const [user, profile] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { image: true },
      }),
      this.prisma.instructorProfile.findUnique({
        where: { user_id: userId },
        select: {
          id: true,
          headline: true,
          bio: true,
          profile_image: true,
          kyc_status: true,
          kyc_rejection_reason: true,
        },
      }),
    ]);
    const [courses, slots, payouts] = profile
      ? await Promise.all([
          this.prisma.course.count({
            where: { instructor_id: profile.id, status: 'published' },
          }),
          this.prisma.availabilitySlot.count({
            where: { instructor_id: profile.id, starts_at: { gt: new Date() } },
          }),
          this.prisma.payout.count({ where: { instructor_id: profile.id } }),
        ])
      : [0, 0, 0];

    const status = profile?.kyc_status ?? 'pending';
    const steps: OnboardingStep[] = [
      {
        id: 'profile',
        done:
          !!profile?.headline?.trim() &&
          (profile?.bio?.trim().length ?? 0) >= MIN_BIO_LENGTH,
        href: '/settings/instructor?tab=profile',
      },
      {
        id: 'photo',
        done: !!(profile?.profile_image || user?.image),
        href: '/settings/instructor?tab=profile',
      },
      {
        id: 'identity',
        done: status === 'approved',
        status,
        reason: status === 'rejected' ? profile?.kyc_rejection_reason : null,
        href: '/settings/instructor?tab=kyc',
      },
      {
        id: 'teach',
        done: courses > 0 || slots > 0,
        href:
          courses > 0 || status !== 'approved'
            ? '/instructor/courses'
            : '/instructor/courses/new',
      },
      {
        id: 'payout',
        done: payouts > 0,
        optional: true,
        href: '/instructor/payouts',
      },
    ];
    const required = steps.filter((s) => !s.optional);
    return {
      steps,
      done: required.filter((s) => s.done).length,
      total: required.length,
      complete: required.every((s) => s.done),
      counts: { publishedCourses: courses, upcomingSlots: slots },
    };
  }
}
