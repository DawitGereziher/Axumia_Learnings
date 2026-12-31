import * as X from './xapi-statements';

const ctx = {
  homePage: 'https://learn.axumia.test/',
  userId: 'user-1',
  registration: 'reg-1',
  at: new Date('2026-12-15T10:00:00Z'),
};
const course = { id: 'c1', title: 'Biology' };
const lesson = { id: 'l1', title: 'Cells' };

describe('xAPI statements', () => {
  it('identifies learners by account, never by email', () => {
    const s = X.lessonCompleted(ctx, course, lesson);
    expect(s.actor).toEqual({
      objectType: 'Agent',
      account: { homePage: 'https://learn.axumia.test/', name: 'user-1' },
    });
    expect(JSON.stringify(s)).not.toContain('mbox');
    expect(s.version).toBe('2.0.0');
    expect(s.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('uses ADL verbs, activity types and course context', () => {
    const s = X.lessonCompleted(ctx, course, lesson);
    expect(s.verb.id).toBe('http://adlnet.gov/expapi/verbs/completed');
    expect(s.object.id).toBe(
      'https://learn.axumia.test/xapi/activities/lesson/l1',
    );
    expect(s.object.definition?.type).toBe(
      'http://adlnet.gov/expapi/activities/lesson',
    );
    expect(s.context?.registration).toBe('reg-1');
    expect(s.context?.contextActivities?.parent?.[0].id).toBe(
      'https://learn.axumia.test/xapi/activities/course/c1',
    );
    expect(s.timestamp).toBe('2026-12-15T10:00:00.000Z');
  });

  it('reports a quiz as attempted then passed, with scaled score and duration', () => {
    const [attempted, passed] = X.quizResult(
      ctx,
      course,
      lesson,
      { id: 'q1', title: 'Quiz' },
      { scorePercent: 85, passed: true, durationS: 125 },
    );
    expect(attempted.verb.id).toBe(X.VERB.attempted);
    expect(passed.verb.id).toBe(X.VERB.passed);
    expect(passed.result).toEqual({
      score: { scaled: 0.85, raw: 85, min: 0, max: 100 },
      success: true,
      completion: true,
      duration: 'PT2M5S',
    });
    const [, failed] = X.quizResult(
      ctx,
      course,
      lesson,
      { id: 'q1', title: 'Quiz' },
      { scorePercent: 40, passed: false, durationS: 0 },
    );
    expect(failed.verb.id).toBe(X.VERB.failed);
  });

  it('writes ISO 8601 durations', () => {
    expect(X.isoDuration(0)).toBe('PT0S');
    expect(X.isoDuration(59.5)).toBe('PT59.5S');
    expect(X.isoDuration(3600)).toBe('PT1H');
    expect(X.isoDuration(3725)).toBe('PT1H2M5S');
  });

  it('records a certificate as earned', () => {
    const s = X.certificateEarned(ctx, course, 'AXM-AAAA-BBBB-CCCC-DDDD');
    expect(s.verb.id).toBe(X.VERB.earned);
    expect(s.object.id).toBe(
      'https://learn.axumia.test/xapi/activities/certificate/AXM-AAAA-BBBB-CCCC-DDDD',
    );
  });
});
