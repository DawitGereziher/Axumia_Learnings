import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BookingsService, MAX_RESCHEDULES } from './bookings.service';
import { icsText, sessionInvite } from './calendar-invite';
import { sessionPrice } from './session-pricing';

const HOUR = 3_600_000;
const at = (h: number) => new Date(Date.now() + h * HOUR);

function build(
  over: Partial<Record<string, unknown>> = {},
  nextSlot: Record<string, unknown> | null = {},
) {
  const oldStart = (over.oldStart as Date) ?? at(72);
  const booking = {
    id: 'b1',
    status: 'confirmed',
    student_id: 'stu',
    instructor_id: 'ins',
    slot_id: 's1',
    session_type: '1-on-1',
    price_paid: sessionPrice(
      600,
      oldStart,
      new Date(oldStart.getTime() + HOUR),
      '1-on-1',
    ),
    reschedule_count: 0,
    meeting_link: 'https://meet.google.com/abc-defg-hij',
    slot: { starts_at: oldStart, ends_at: new Date(oldStart.getTime() + HOUR) },
    student: { first_name: 'Abebe', last_name: 'K' },
    instructor: {
      user_id: 'teach',
      hourly_rate: 600,
      user: { first_name: 'Tsion', last_name: 'M', email: 't@x' },
    },
    ...over,
  };
  const start = at(96);
  const slot =
    nextSlot === null
      ? null
      : {
          id: 's2',
          instructor_id: 'ins',
          starts_at: start,
          ends_at: new Date(start.getTime() + HOUR),
          session_type: '1-on-1',
          max_participants: 1,
          current_participants: 0,
          ...nextSlot,
        };
  const tx = {
    availabilitySlot: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUnique: jest
        .fn()
        .mockResolvedValue({ current_participants: 1, max_participants: 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    booking: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
  const prisma = {
    booking: { findUnique: jest.fn().mockResolvedValue(booking) },
    availabilitySlot: { findUnique: jest.fn().mockResolvedValue(slot) },
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  const queue = { remove: jest.fn().mockResolvedValue(undefined) };
  const inbox = { notifyEventAndEmail: jest.fn().mockResolvedValue(undefined) };
  const svc = new BookingsService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    queue as never,
    {} as never,
    inbox as never,
  );
  return { svc, tx, queue, inbox };
}

describe('moving a session (part 24)', () => {
  it('takes the new time, frees the old one and sends it back to the instructor', async () => {
    const { svc, tx, queue, inbox } = build();
    const r = await svc.rescheduleBooking('b1', 'stu', 's2');
    expect(r.status).toBe('pending');
    expect(tx.booking.updateMany.mock.calls[0][0].data).toMatchObject({
      slot_id: 's2',
      status: 'pending',
      meeting_link: null,
      reschedule_count: { increment: 1 },
    });
    expect(tx.$executeRaw).toHaveBeenCalled(); // old slot released
    expect(queue.remove).toHaveBeenCalledTimes(2); // both reminders
    expect(inbox.notifyEventAndEmail.mock.calls[0][0]).toBe('teach');
    expect(inbox.notifyEventAndEmail.mock.calls[0][1]).toBe(
      'booking_rescheduled',
    );
  });

  it('refuses inside the 24 hours before a confirmed session', async () => {
    const { svc } = build({ oldStart: at(5) });
    await expect(svc.rescheduleBooking('b1', 'stu', 's2')).rejects.toThrow(
      '24 hours',
    );
  });

  it('refuses another instructor, another length or a slot that is taken', async () => {
    await expect(
      build({}, { instructor_id: 'other' }).svc.rescheduleBooking(
        'b1',
        'stu',
        's2',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    const twoHours = build(
      {},
      { ends_at: new Date(at(96).getTime() + 2 * HOUR) },
    );
    await expect(
      twoHours.svc.rescheduleBooking('b1', 'stu', 's2'),
    ).rejects.toThrow('same length');
    const taken = build();
    taken.tx.availabilitySlot.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      taken.svc.rescheduleBooking('b1', 'stu', 's2'),
    ).rejects.toThrow('just taken');
  });

  it('stops after the limit, and only the student moves it', async () => {
    await expect(
      build({ reschedule_count: MAX_RESCHEDULES }).svc.rescheduleBooking(
        'b1',
        'stu',
        's2',
      ),
    ).rejects.toThrow('already been moved');
    await expect(
      build().svc.rescheduleBooking('b1', 'someone', 's2'),
    ).rejects.toThrow('Not your booking');
  });
});

describe('calendar file (part 24)', () => {
  it('writes a valid event in UTC with the join link', () => {
    const ics = sessionInvite({
      bookingId: 'b1',
      startsAt: new Date('2026-12-30T07:00:00Z'),
      endsAt: new Date('2026-12-30T08:00:00Z'),
      title: 'Axumia session with Tsion, M',
      description: 'Join: https://meet.google.com/abc-defg-hij',
      url: 'https://meet.google.com/abc-defg-hij',
      sequence: 1,
      now: new Date('2026-12-27T10:00:00Z'),
    });
    expect(ics).toContain('DTSTART:20261230T070000Z\r\n');
    expect(ics).toContain('DTEND:20261230T080000Z\r\n');
    expect(ics).toContain('UID:booking-b1@axumia\r\n');
    expect(ics).toContain('SUMMARY:Axumia session with Tsion\\, M\r\n');
    expect(ics).toContain('SEQUENCE:1');
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(
      true,
    );
    expect(icsText('a;b\nc')).toBe('a\\;b\\nc');
  });

  it('is only for the people in the session', async () => {
    const { svc } = build();
    await expect(svc.calendarFile('b1', 'stranger')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(svc.calendarFile('b1', 'stu')).resolves.toContain(
      'Axumia session with Tsion M',
    );
  });
});
