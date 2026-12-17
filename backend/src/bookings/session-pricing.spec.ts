import { isSessionType, sessionPrice } from './session-pricing';

describe('session pricing', () => {
  const start = new Date('2027-01-10T09:00:00Z');
  const hour = (h: number) => new Date(start.getTime() + h * 3_600_000);

  it('charges the hourly rate for an hour of 1-on-1', () => {
    expect(sessionPrice(500, start, hour(1), '1-on-1')).toBe(500);
  });

  it('scales with the slot length', () => {
    expect(sessionPrice(500, start, hour(1.5), '1-on-1')).toBe(750);
  });

  it('charges each student a share in group sessions', () => {
    expect(sessionPrice(500, start, hour(1), '1-on-many')).toBe(300);
    expect(sessionPrice(500, start, hour(2), 'group-class')).toBe(400);
  });

  it('only knows the three session types', () => {
    expect(isSessionType('group-class')).toBe(true);
    expect(isSessionType('Consultation')).toBe(false);
    expect(isSessionType(undefined)).toBe(false);
  });
});
