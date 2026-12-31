import { InstructorOnboardingService } from './instructor-onboarding.service';

function setup(
  profile: Record<string, unknown> | null,
  counts = [0, 0, 0],
  image: string | null = null,
) {
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue({ image }) },
    instructorProfile: { findUnique: jest.fn().mockResolvedValue(profile) },
    course: { count: jest.fn().mockResolvedValue(counts[0]) },
    availabilitySlot: { count: jest.fn().mockResolvedValue(counts[1]) },
    payout: { count: jest.fn().mockResolvedValue(counts[2]) },
  };
  return new InstructorOnboardingService(prisma as never);
}

describe('instructor onboarding (part 13)', () => {
  it('starts with nothing done for someone who has not applied', async () => {
    const r = await setup(null).forUser('u1');
    expect(r.done).toBe(0);
    expect(r.total).toBe(4);
    expect(r.steps.find((s) => s.id === 'identity')?.status).toBe('pending');
  });

  it('shows the reason when the identity check was rejected', async () => {
    const r = await setup({
      id: 'p1',
      headline: 'Maths tutor',
      bio: 'x'.repeat(100),
      profile_image: 'a.webp',
      kyc_status: 'rejected',
      kyc_rejection_reason: 'The ID photo is blurred',
    }).forUser('u1');
    expect(r.steps.find((s) => s.id === 'identity')).toMatchObject({
      done: false,
      status: 'rejected',
      reason: 'The ID photo is blurred',
    });
    expect(r.done).toBe(2);
  });

  it('is complete once verified and teaching, payout being optional', async () => {
    const r = await setup(
      {
        id: 'p1',
        headline: 'Maths',
        bio: 'y'.repeat(90),
        profile_image: null,
        kyc_status: 'approved',
      },
      [1, 0, 0],
      'me.webp',
    ).forUser('u1');
    expect(r.complete).toBe(true);
    expect(r.steps.find((s) => s.id === 'payout')).toMatchObject({
      done: false,
      optional: true,
    });
  });

  it('asks for a longer bio', async () => {
    const r = await setup({
      id: 'p1',
      headline: 'Maths',
      bio: 'Short.',
      kyc_status: 'pending',
    }).forUser('u1');
    expect(r.steps.find((s) => s.id === 'profile')?.done).toBe(false);
  });
});
