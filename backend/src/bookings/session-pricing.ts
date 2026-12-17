/**
 * Session types an instructor can offer on a slot, how many students each takes and the share
 * of the hourly rate each student pays. Decided on the server from the slot, never by the student.
 */
export const SESSION_TYPES = {
  '1-on-1': { multiplier: 1.0, maxParticipants: 1 },
  '1-on-many': { multiplier: 0.6, maxParticipants: 5 },
  'group-class': { multiplier: 0.4, maxParticipants: 20 },
} as const;
export type SessionType = keyof typeof SESSION_TYPES;
export const SESSION_TYPE_NAMES = Object.keys(SESSION_TYPES) as SessionType[];

export function isSessionType(value: unknown): value is SessionType {
  return typeof value === 'string' && value in SESSION_TYPES;
}

/** Price one student pays: hourly rate × slot length in hours × the type's share, to 2 decimals. */
export function sessionPrice(
  hourlyRate: number,
  startsAt: Date,
  endsAt: Date,
  type: SessionType,
): number {
  const hours = Math.max(0, endsAt.getTime() - startsAt.getTime()) / 3_600_000;
  return (
    Math.round(hourlyRate * hours * SESSION_TYPES[type].multiplier * 100) / 100
  );
}
