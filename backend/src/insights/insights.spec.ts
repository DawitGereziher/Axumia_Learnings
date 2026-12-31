import {
  addisDay,
  addisDayRange,
  bucket,
  evaluate,
  parseVariants,
  participates,
  twoProportionP,
} from './flags';
import { alsoTaken, atRisk } from './recommend';

const flag = (o: Record<string, unknown> = {}) => ({
  key: 'new-home',
  enabled: true,
  rollout_pct: 100,
  audience: 'all',
  variants: null as unknown,
  ...o,
});
const adult = { id: 'u1', role: 'student', minor: false };

describe('feature flags', () => {
  it('is stable per person and spreads people evenly', () => {
    expect(bucket('k', 'u1')).toBe(bucket('k', 'u1'));
    let on = 0;
    for (let i = 0; i < 4000; i++) {
      if (evaluate(flag({ rollout_pct: 25 }), { ...adult, id: `u${i}` })) on++;
    }
    expect(on / 4000).toBeGreaterThan(0.22);
    expect(on / 4000).toBeLessThan(0.28);
  });
  it('respects the switch and the audience', () => {
    expect(evaluate(flag({ enabled: false }), adult)).toBe(false);
    expect(evaluate(flag({ audience: 'instructors' }), adult)).toBe(false);
    expect(
      evaluate(flag({ audience: 'adults' }), { ...adult, minor: true }),
    ).toBe(false);
  });
  it('splits an experiment by weight and keeps under-18s on control', () => {
    const exp = flag({
      variants: [
        { key: 'control', weight: 50 },
        { key: 'b', weight: 50 },
      ],
    });
    const seen = { control: 0, b: 0 } as Record<string, number>;
    for (let i = 0; i < 4000; i++)
      seen[evaluate(exp, { ...adult, id: `p${i}` }) as string]++;
    expect(seen.b / 4000).toBeGreaterThan(0.45);
    expect(seen.b / 4000).toBeLessThan(0.55);
    expect(evaluate(exp, { ...adult, minor: true })).toBe('control');
    expect(participates(exp, { ...adult, minor: true })).toBe(false);
    expect(participates(exp, adult)).toBe(true);
  });
  it('needs control first and two versions', () => {
    expect(
      parseVariants([
        { key: 'b', weight: 1 },
        { key: 'control', weight: 1 },
      ]),
    ).toBeNull();
    expect(parseVariants([{ key: 'control', weight: 1 }])).toBeNull();
    expect(
      parseVariants([
        { key: 'control', weight: 1 },
        { key: 'B!', weight: 1 },
      ]),
    ).toBeNull();
  });
  it('compares two shares', () => {
    expect(
      twoProportionP({ n: 1000, x: 100 }, { n: 1000, x: 150 })!,
    ).toBeLessThan(0.01);
    expect(
      twoProportionP({ n: 100, x: 10 }, { n: 100, x: 11 })!,
    ).toBeGreaterThan(0.5);
    expect(twoProportionP({ n: 0, x: 0 }, { n: 10, x: 1 })).toBeNull();
  });
  it('uses Addis Ababa days', () => {
    expect(addisDay(new Date('2027-01-01T22:30:00Z'))).toBe('2027-01-02');
    expect(addisDayRange('2027-01-02').from.toISOString()).toBe(
      '2027-01-01T21:00:00.000Z',
    );
  });
});

describe('recommendations and stopped courses', () => {
  it('suggests what learners of my courses also took', () => {
    const pairs = [
      { course_id: 'a', others: ['a', 'b', 'c'] },
      { course_id: 'a', others: ['a', 'b'] },
      { course_id: 'z', others: ['z', 'y'] },
    ];
    expect(alsoTaken(['a'], pairs, 5)).toEqual([
      { course_id: 'b', score: 2 },
      { course_id: 'c', score: 1 },
    ]);
  });
  it('counts a course as stopped after a quiet week and gives up after 45 days', () => {
    const now = new Date('2027-02-01T00:00:00Z');
    const base = {
      created_at: new Date('2027-01-01T00:00:00Z'),
      completed_at: null,
      access_revoked_at: null,
      completion_pct: 30,
    };
    expect(
      atRisk({ ...base, last_activity: new Date('2027-01-28T00:00:00Z') }, now),
    ).toBe(false);
    expect(
      atRisk({ ...base, last_activity: new Date('2027-01-20T00:00:00Z') }, now),
    ).toBe(true);
    expect(
      atRisk({ ...base, last_activity: new Date('2026-12-01T00:00:00Z') }, now),
    ).toBe(false);
    expect(
      atRisk({ ...base, completion_pct: 97, last_activity: null }, now),
    ).toBe(false);
  });
});
