import { NotFoundException } from '@nestjs/common';
import { HelpRequestsService } from './help-requests.service';

const bid = (id: string, helperUserId: string) => ({
  id,
  amount: 100,
  helper: {
    id: `p-${helperUserId}`,
    user_id: helperUserId,
    user: { first_name: 'H' },
  },
});

const request = {
  id: 'r1',
  student_id: 'student',
  title: 'Help',
  bids: [bid('b1', 'helperA'), bid('b2', 'helperB')],
  session: { id: 's1', bid_id: 'b2', meeting_url: 'https://meet.example/x' },
};

function service(found: unknown = request) {
  const prisma = {
    helpRequest: { findUnique: jest.fn().mockResolvedValue(found) },
    sessionReview: {
      groupBy: jest.fn().mockResolvedValue([
        {
          instructor_id: 'p-helperB',
          _avg: { overall_rating: 4.67 },
          _count: { _all: 3 },
        },
      ]),
    },
  };
  return new HelpRequestsService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

describe('HelpRequestsService.getRequest visibility', () => {
  it('shows the owner every bid and the session, without helper user ids', async () => {
    const res = await service().getRequest('r1', {
      id: 'student',
      role: 'student',
    });
    expect(res.bids).toHaveLength(2);
    expect(res.session).toMatchObject(request.session);
    expect(res.bids.every((b) => !('user_id' in b.helper))).toBe(true);
  });

  it('shows an admin every bid', async () => {
    const res = await service().getRequest('r1', {
      id: 'admin',
      role: 'admin',
    });
    expect(res.bids).toHaveLength(2);
  });

  it('shows another helper only their own bid and no session', async () => {
    const res = await service().getRequest('r1', {
      id: 'helperA',
      role: 'instructor',
    });
    expect(res.bids.map((b) => b.id)).toEqual(['b1']);
    expect(res.bid_count).toBe(2);
    expect(res.session).toBeNull();
  });

  it('shows the chosen helper the session', async () => {
    const res = await service().getRequest('r1', {
      id: 'helperB',
      role: 'instructor',
    });
    expect(res.bids.map((b) => b.id)).toEqual(['b2']);
    expect(res.session).toMatchObject(request.session);
  });

  it('hides all bids from an unrelated user', async () => {
    const res = await service().getRequest('r1', {
      id: 'someone',
      role: 'student',
    });
    expect(res.bids).toEqual([]);
    expect(res.session).toBeNull();
  });

  it('returns 404 for a missing request', async () => {
    await expect(
      service(null).getRequest('x', { id: 'a', role: 'student' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("shows each helper's rating beside their bid (part 25)", async () => {
    const res = await service().getRequest('r1', {
      id: 'student',
      role: 'student',
    });
    const ratings = res.bids.map(
      (b) => (b.helper as { rating: unknown }).rating,
    );
    expect(ratings).toEqual([null, { average: 4.7, count: 3 }]);
  });
});
