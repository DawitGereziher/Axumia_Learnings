import {
  DEFAULT_BKT,
  MASTERY_THRESHOLD,
  PLACEMENT_BKT,
  REVIEW_RECALL,
  SKIP_THRESHOLD,
  adaptiveOrder,
  applyAnswer,
  guessChance,
  initialState,
  nextReviewAt,
  pickByDifficulty,
  placementNext,
  recall,
  reviewOrder,
  skillStatus,
  updateKnown,
} from './mastery-model';

const H = 3_600_000;
const t0 = new Date('2027-01-04T06:00:00Z');
const at = (hours: number) => new Date(t0.getTime() + hours * H);

describe('mastery model', () => {
  it('guess chance follows the question type', () => {
    expect(guessChance('true_false', 2)).toBe(0.5);
    expect(guessChance('multiple_choice', 4)).toBe(0.25);
    expect(guessChance('multiple_choice', 0)).toBe(0.25);
    expect(guessChance('text', 0)).toBe(0.05);
  });

  it('a right answer raises p_known, a wrong one lowers it', () => {
    const up = updateKnown(0.5, true, 0.25, { ...DEFAULT_BKT, pLearn: 0 });
    const down = updateKnown(0.5, false, 0.25, { ...DEFAULT_BKT, pLearn: 0 });
    expect(up).toBeGreaterThan(0.5);
    expect(down).toBeLessThan(0.5);
    // A lucky true/false guess is weaker evidence than a typed answer
    expect(updateKnown(0.5, true, 0.5)).toBeLessThan(
      updateKnown(0.5, true, 0.05),
    );
  });

  it('needs several right answers before a skill counts as mastered', () => {
    let s = initialState();
    const hours = [0, 2, 26, 80, 200, 400];
    for (const h of hours) {
      s = applyAnswer(s, { correct: true, guess: 0.25, at: at(h) });
      if (s.attempts < 3) expect(s.mastered_at).toBeNull();
    }
    expect(s.p_known).toBeGreaterThanOrEqual(MASTERY_THRESHOLD);
    expect(s.mastered_at).not.toBeNull();
    expect(skillStatus(s, at(401))).toBe('mastered');
  });

  it('spaced right answers make memory last longer; a wrong answer shortens it', () => {
    let s = initialState();
    s = applyAnswer(s, { correct: true, guess: 0.25, at: at(0) });
    const first = s.half_life_h;
    s = applyAnswer(s, { correct: true, guess: 0.25, at: at(30) });
    expect(s.half_life_h).toBeGreaterThan(first);
    const long = s.half_life_h;
    s = applyAnswer(s, { correct: false, guess: 0.25, at: at(60) });
    expect(s.half_life_h).toBeLessThan(long);
  });

  it('answers in quick succession do not stretch the half-life', () => {
    let s = applyAnswer(initialState(), {
      correct: true,
      guess: 0.25,
      at: at(0),
    });
    const h = s.half_life_h;
    s = applyAnswer(s, { correct: true, guess: 0.25, at: at(0.1) });
    expect(s.half_life_h).toBe(h);
  });

  it('a late offline answer never moves last seen backwards', () => {
    let s = applyAnswer(initialState(), {
      correct: true,
      guess: 0.25,
      at: at(10),
    });
    s = applyAnswer(s, { correct: true, guess: 0.25, at: at(5) });
    expect(s.last_seen_at).toEqual(at(10));
  });

  it('schedules review when recall reaches the review level', () => {
    const due = nextReviewAt(t0, 24);
    expect(recall(t0, 24, due)).toBeCloseTo(REVIEW_RECALL, 5);
    expect(recall(null, 24, t0)).toBe(0);
  });

  it('a mastered skill shows as fading once recall drops', () => {
    const s = {
      attempts: 5,
      mastered_at: t0,
      last_seen_at: t0,
      half_life_h: 24,
    };
    expect(skillStatus(s, at(1))).toBe('mastered');
    expect(skillStatus(s, at(48))).toBe('fading');
    expect(skillStatus({ ...s, attempts: 0 }, at(1))).toBe('new');
  });

  it('placement: two right answers are enough to skip, one wrong answer is not', () => {
    let p = PLACEMENT_BKT.pInit;
    p = updateKnown(p, true, 0.25, PLACEMENT_BKT);
    p = updateKnown(p, true, 0.25, PLACEMENT_BKT);
    expect(p).toBeGreaterThanOrEqual(SKIP_THRESHOLD);
    expect(updateKnown(0.5, false, 0.25, PLACEMENT_BKT)).toBeLessThan(0.3);
  });

  it('placement asks the most uncertain skill, at most twice', () => {
    expect(
      placementNext([
        { skill_id: 'a', p_known: 0.9, asked: 1 },
        { skill_id: 'b', p_known: 0.5, asked: 0 },
      ]),
    ).toBe('b');
    expect(
      placementNext([{ skill_id: 'a', p_known: 0.5, asked: 2 }]),
    ).toBeNull();
  });

  it('review puts due skills first, lowest recall first', () => {
    const order = reviewOrder([
      { skill_id: 'fresh', p_known: 0.2, attempts: 0, recall: 0 },
      { skill_id: 'ok', p_known: 0.6, attempts: 3, recall: 0.9 },
      { skill_id: 'due2', p_known: 0.9, attempts: 3, recall: 0.5 },
      { skill_id: 'due1', p_known: 0.9, attempts: 3, recall: 0.2 },
    ]).map((s) => s.skill_id);
    expect(order).toEqual(['due1', 'due2', 'ok']);
  });

  it('adaptive practice mixes weak skills with fading ones, new skills last', () => {
    const order = adaptiveOrder([
      { skill_id: 'new', p_known: 0.2, attempts: 0, recall: 0 },
      { skill_id: 'w1', p_known: 0.3, attempts: 2, recall: 0.9 },
      { skill_id: 'w2', p_known: 0.5, attempts: 2, recall: 0.9 },
      { skill_id: 'w3', p_known: 0.7, attempts: 2, recall: 0.9 },
      { skill_id: 'fade', p_known: 0.97, attempts: 6, recall: 0.4 },
    ]).map((s) => s.skill_id);
    expect(order).toEqual(['w1', 'w2', 'fade', 'w3', 'new']);
  });

  it('picks the question nearest the target difficulty, avoiding recent ones', () => {
    const qs = [
      { id: 'easy', difficulty: -2 },
      { id: 'mid', difficulty: 0 },
      { id: 'hard', difficulty: 2 },
    ];
    expect(pickByDifficulty(qs, 0.2, new Set())?.id).toBe('mid');
    expect(pickByDifficulty(qs, 0.2, new Set(['mid']))?.id).not.toBe('mid');
    expect(pickByDifficulty([], 0, new Set())).toBeNull();
  });
});
