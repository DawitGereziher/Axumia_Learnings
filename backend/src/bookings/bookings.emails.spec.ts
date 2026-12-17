import { BookingsService } from './bookings.service';
import {
  JOB_BOOKING_CANCELLED,
  JOB_BOOKING_REJECTED,
} from '../queue/queue.constants';

function build(status: string, add: jest.Mock) {
  const booking = {
    id: 'b1',
    status,
    notes: null,
    slot_id: 's1',
    student_id: 'stu',
    slot: { starts_at: new Date('2026-03-10T07:00:00Z') },
    student: { email: 'student@example.com' },
    instructor: { user_id: 'teach', user: { email: 'teacher@example.com' } },
  };
  const tx = {
    booking: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
  const prisma = {
    booking: { findUnique: jest.fn().mockResolvedValue(booking) },
    transaction: { findFirst: jest.fn().mockResolvedValue(null) },
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  const queue = { add, remove: jest.fn().mockResolvedValue(undefined) };
  return new BookingsService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    queue as never,
    { awardFromServer: jest.fn().mockResolvedValue(undefined) } as never,
  );
}

describe('booking emails (X-05)', () => {
  it('a rejected booking emails the student', async () => {
    const add = jest.fn().mockResolvedValue(undefined);
    await build('pending', add).rejectBooking('b1', 'teach', 'Sick');
    expect(add).toHaveBeenCalledWith(
      JOB_BOOKING_REJECTED,
      expect.objectContaining({
        email: 'student@example.com',
        reason: 'Sick',
      }),
    );
  });

  it('a cancelled pending booking emails the student and the instructor', async () => {
    const add = jest.fn().mockResolvedValue(undefined);
    await build('pending', add).cancelBooking('b1', 'stu');
    const sent = add.mock.calls.filter((c) => c[0] === JOB_BOOKING_CANCELLED);
    expect(sent.map((c) => c[1].email).sort()).toEqual([
      'student@example.com',
      'teacher@example.com',
    ]);
  });

  it('cancelling before payment does not tell the instructor', async () => {
    const add = jest.fn().mockResolvedValue(undefined);
    await build('awaiting_payment', add).cancelBooking('b1', 'stu');
    expect(add.mock.calls.map((c) => c[1].email)).toEqual([
      'student@example.com',
    ]);
  });

  it('a queue failure does not fail the cancellation', async () => {
    const add = jest.fn().mockRejectedValue(new Error('redis down'));
    await expect(
      build('pending', add).cancelBooking('b1', 'stu'),
    ).resolves.toMatchObject({ message: 'Booking cancelled.' });
  });
});
