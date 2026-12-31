import { BookingsService } from './bookings.service';

function build(
  status: string,
  inbox: { notifyEvent: jest.Mock },
  add?: jest.Mock,
) {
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
    booking: {
      findUnique: jest.fn().mockResolvedValue(booking),
      update: jest.fn().mockResolvedValue({ ...booking, status: 'confirmed' }),
    },
    transaction: { findFirst: jest.fn().mockResolvedValue(null) },
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  const queue = {
    add: add ?? jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  return new BookingsService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    queue as never,
    { awardFromServer: jest.fn().mockResolvedValue(undefined) } as never,
    inbox as never,
  );
}

const recipients = (notify: jest.Mock) =>
  notify.mock.calls.map((c) => [c[0], c[1]]);

describe('booking inbox entries', () => {
  it('a confirmed booking tells the student in the inbox', async () => {
    const inbox = { notifyEvent: jest.fn().mockResolvedValue(undefined) };
    await build('pending', inbox).confirmBooking(
      'b1',
      'teach',
      'https://zoom.us/j/123456789',
    );
    expect(recipients(inbox.notifyEvent)).toEqual([
      ['stu', 'booking_confirmed'],
    ]);
  });

  it('a rejected booking tells the student', async () => {
    const inbox = { notifyEvent: jest.fn().mockResolvedValue(undefined) };
    await build('pending', inbox).rejectBooking('b1', 'teach', 'Sick');
    expect(recipients(inbox.notifyEvent)).toEqual([
      ['stu', 'booking_rejected'],
    ]);
    expect(inbox.notifyEvent.mock.calls[0][2].reason).toBe('Sick');
  });

  it('a cancelled pending booking tells the student and the instructor', async () => {
    const inbox = { notifyEvent: jest.fn().mockResolvedValue(undefined) };
    await build('pending', inbox).cancelBooking('b1', 'stu');
    expect(recipients(inbox.notifyEvent)).toEqual([
      ['stu', 'booking_cancelled'],
      ['teach', 'booking_cancelled_notice'],
    ]);
  });

  it('the inbox is written even when the email queue is down', async () => {
    const inbox = { notifyEvent: jest.fn().mockResolvedValue(undefined) };
    const add = jest.fn().mockRejectedValue(new Error('redis down'));
    await expect(
      build('awaiting_payment', inbox, add).cancelBooking('b1', 'stu'),
    ).resolves.toMatchObject({ message: 'Booking cancelled.' });
    expect(recipients(inbox.notifyEvent)).toEqual([
      ['stu', 'booking_cancelled'],
    ]);
  });
});
