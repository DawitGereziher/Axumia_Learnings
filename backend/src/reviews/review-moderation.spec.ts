import { NotFoundException } from '@nestjs/common';
import { ReviewManagementService } from './review-management.service';

function setup(review: { user_id: string; is_hidden: boolean } | null) {
  const prisma = {
    courseReview: {
      findUnique: jest
        .fn()
        .mockResolvedValue(
          review && { ...review, course: { title: 'Ge’ez basics' } },
        ),
      update: jest.fn().mockReturnValue('update'),
    },
    reviewReport: { updateMany: jest.fn().mockReturnValue('reports') },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  const inbox = { notifyEventAndEmail: jest.fn().mockResolvedValue(undefined) };
  return {
    svc: new ReviewManagementService(prisma as never, inbox as never),
    prisma,
    inbox,
  };
}

describe('review moderation (part 22)', () => {
  it('hides with the reason, settles every open report and tells the reviewer', async () => {
    const { svc, prisma, inbox } = setup({ user_id: 'u1', is_hidden: false });
    await svc.moderateReview(
      'r1',
      'hide',
      'admin1',
      'It shared a phone number',
    );
    expect(prisma.courseReview.update.mock.calls[0][0].data).toMatchObject({
      is_hidden: true,
      moderation_reason: 'It shared a phone number',
    });
    expect(prisma.reviewReport.updateMany.mock.calls[0][0]).toMatchObject({
      where: { review_id: 'r1', status: 'pending' },
      data: {
        status: 'resolved',
        resolution: 'Review hidden: It shared a phone number',
      },
    });
    expect(prisma.$transaction).toHaveBeenCalledWith(['update', 'reports']);
    expect(inbox.notifyEventAndEmail).toHaveBeenCalledWith(
      'u1',
      'review_hidden',
      {
        course: 'Ge’ez basics',
        reason: 'It shared a phone number',
      },
    );
  });

  it("doesn't tell the reviewer twice", async () => {
    const { svc, inbox } = setup({ user_id: 'u1', is_hidden: true });
    await svc.moderateReview('r1', 'hide', 'admin1');
    expect(inbox.notifyEventAndEmail).not.toHaveBeenCalled();
  });

  it('features and unfeatures', async () => {
    const { svc, prisma } = setup({ user_id: 'u1', is_hidden: false });
    await svc.moderateReview('r1', 'unfeature', 'admin1');
    expect(prisma.courseReview.update.mock.calls[0][0].data).toEqual({
      is_featured: false,
    });
  });

  it('says when the review is gone', async () => {
    const { svc } = setup(null);
    await expect(svc.moderateReview('r1', 'hide', 'a')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
