import {
  checkScores,
  cleanPost,
  cohortWeek,
  formGroups,
  isJoinable,
  isMeetingLink,
  joinCode,
  normaliseCode,
  pickForReview,
} from './cohort-rules';

describe('cohort rules', () => {
  it('makes join codes without look-alike letters, and reads them back loosely', () => {
    const c = joinCode();
    expect(c).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(normaliseCode(' ab-cd 23 ')).toBe('ABCD23');
  });

  it('opens a class 15 minutes early and closes it when it ends', () => {
    const start = new Date('2030-01-01T10:00:00Z');
    expect(isJoinable(start, 60, new Date('2030-01-01T09:40:00Z'))).toBe(false);
    expect(isJoinable(start, 60, new Date('2030-01-01T09:46:00Z'))).toBe(true);
    expect(isJoinable(start, 60, new Date('2030-01-01T11:00:00Z'))).toBe(true);
    expect(isJoinable(start, 60, new Date('2030-01-01T11:01:00Z'))).toBe(false);
  });

  it('accepts Meet, Zoom and Teams links only', () => {
    expect(isMeetingLink('https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(isMeetingLink('https://us02web.zoom.us/j/123456789?pwd=x')).toBe(
      true,
    );
    expect(
      isMeetingLink('https://teams.microsoft.com/l/meetup-join/19%3a'),
    ).toBe(true);
    expect(isMeetingLink('http://meet.google.com/abc-defg-hij')).toBe(false);
    expect(
      isMeetingLink('https://evil.example/meet.google.com/abc-defg-hij'),
    ).toBe(false);
  });

  it('forms groups of about the asked size and never mixes under-18s with adults', () => {
    const members = [
      ...Array.from({ length: 11 }, (_, i) => ({
        user_id: `a${i}`,
        minor: false,
      })),
      ...Array.from({ length: 4 }, (_, i) => ({
        user_id: `m${i}`,
        minor: true,
      })),
    ];
    const groups = formGroups(members, 5, () => 0);
    expect(groups.flat().sort()).toEqual(members.map((m) => m.user_id).sort());
    for (const g of groups) {
      const minors = g.filter((id) => id.startsWith('m')).length;
      expect(minors === 0 || minors === g.length).toBe(true);
      expect(g.length).toBeGreaterThanOrEqual(3);
      expect(g.length).toBeLessThanOrEqual(6);
    }
  });

  it('gives reviewers the work with the fewest reviews, never their own or one they had', () => {
    const t = (m: number) => new Date(2030, 0, 1, 0, m);
    const subs = [
      { id: 's1', user_id: 'u1', reviews: 1, submitted_at: t(1) },
      { id: 's2', user_id: 'u2', reviews: 0, submitted_at: t(2) },
      { id: 's3', user_id: 'u3', reviews: 0, submitted_at: t(3) },
      { id: 's4', user_id: 'u4', reviews: 2, submitted_at: t(0) },
    ];
    expect(pickForReview(subs, 'u2', new Set(), 2)).toBe('s3');
    expect(pickForReview(subs, 'u1', new Set(['s2']), 2)).toBe('s3');
    expect(
      pickForReview(subs, 'u9', new Set(['s1', 's2', 's3']), 2),
    ).toBeNull();
  });

  it('checks rubric scores', () => {
    const rubric = [
      { criterion: 'Clarity', max: 5 },
      { criterion: 'Evidence', max: 3 },
    ];
    expect(checkScores(rubric, { Clarity: 4, Evidence: '2' })).toEqual({
      Clarity: 4,
      Evidence: 2,
    });
    expect(() => checkScores(rubric, { Clarity: 6, Evidence: 1 })).toThrow(
      '0 to 5',
    );
    expect(() => checkScores(rubric, { Clarity: 2 })).toThrow('Evidence');
  });

  it('keeps study group posts free of links, phone numbers and emails', () => {
    const out = cleanPost(
      'Join https://bad.example/x or call 0911223344, mail a@b.com',
    );
    expect(out).toContain('[link removed]');
    expect(out).toContain('[phone]');
    expect(out).toContain('[email]');
    expect(out).not.toMatch(/bad\.example/);
  });

  it('counts cohort weeks from the start day', () => {
    const s = new Date('2030-01-01T00:00:00Z');
    expect(cohortWeek(s, new Date('2029-12-31T00:00:00Z'))).toBe(0);
    expect(cohortWeek(s, new Date('2030-01-07T12:00:00Z'))).toBe(1);
    expect(cohortWeek(s, new Date('2030-01-08T00:00:00Z'))).toBe(2);
  });
});
