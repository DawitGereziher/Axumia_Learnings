import {
  drawQuestions,
  normalCdf,
  pCorrect,
  predictScore,
  studyPlan,
  weakestSkills,
} from './exam-model';

const seq = (vals: number[]) => {
  let i = 0;
  return () => vals[i++ % vals.length];
};

describe('exam model', () => {
  const pool = [
    ...Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, skill_id: 'A' })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: `b${i}`, skill_id: 'B1' })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `x${i}`, skill_id: null })),
  ];
  const tree = new Map([
    ['A', new Set(['A'])],
    ['B', new Set(['B', 'B1'])],
  ]);

  it('draws each section from its skill subtree, then fills from the whole pool', () => {
    const ids = drawQuestions(
      pool,
      [
        { skill_id: 'A', count: 3 },
        { skill_id: 'B', count: 2 },
      ],
      tree,
      8,
      new Set(),
      seq([0.3, 0.7, 0.1]),
    );
    expect(ids).toHaveLength(8);
    expect(new Set(ids).size).toBe(8);
    expect(ids.slice(0, 3).every((id) => id.startsWith('a'))).toBe(true);
    expect(ids.slice(3, 5).every((id) => id.startsWith('b'))).toBe(true);
  });

  it('prefers questions the learner has not seen', () => {
    const seen = new Set(['a0', 'a1', 'a2', 'a3']);
    const ids = drawQuestions(
      pool,
      [{ skill_id: 'A', count: 3 }],
      tree,
      3,
      seen,
    );
    expect(ids.filter((id) => !seen.has(id))).toHaveLength(2);
  });

  it('never draws more than the pool holds', () => {
    expect(drawQuestions(pool, [], tree, 50, new Set())).toHaveLength(
      pool.length,
    );
  });

  it('predicts from mastery, with a wide range and low confidence when evidence is thin', () => {
    const p = predictScore({
      sections: [
        { skill_id: 'A', count: 10 },
        { skill_id: 'B', count: 10 },
      ],
      questionCount: 20,
      states: new Map(),
      pInit: 0.2,
      recentMocks: [],
      passPercent: 50,
    });
    expect(p.percent).toBeCloseTo(pCorrect(0.2) * 100, 1);
    expect(p.confidence).toBe('low');
    expect(p.high - p.low).toBeGreaterThan(30);
    expect(p.pass_chance).toBeLessThan(0.5);
  });

  it('blends recent mock results in and narrows the range', () => {
    const states = new Map([
      ['A', { skill_id: 'A', p_known: 0.9, attempts: 40 }],
      ['B', { skill_id: 'B', p_known: 0.9, attempts: 40 }],
    ]);
    const p = predictScore({
      sections: [
        { skill_id: 'A', count: 10 },
        { skill_id: 'B', count: 10 },
      ],
      questionCount: 60,
      states,
      pInit: 0.2,
      recentMocks: [80, 70],
      passPercent: 50,
    });
    expect(p.percent).toBeCloseTo(0.6 * 75 + 0.4 * pCorrect(0.9) * 100, 1);
    expect(p.confidence).toBe('high');
    expect(p.pass_chance).toBeGreaterThan(0.95);
    expect(p.mocks_used).toBe(2);
  });

  it('plans the skills that would add most to the score first', () => {
    const states = new Map([
      ['A', { skill_id: 'A', p_known: 0.95, attempts: 30 }],
      ['B', { skill_id: 'B', p_known: 0.2, attempts: 10 }],
    ]);
    const weak = weakestSkills(
      [
        { skill_id: 'A', count: 5 },
        { skill_id: 'B', count: 15 },
        { skill_id: 'C', count: 5 },
      ],
      states,
      0.2,
    );
    expect(weak.map((w) => w.skill_id)).toEqual(['B', 'C']);
    const plan = studyPlan(weak, 3, 1);
    expect(plan.map((d) => d.skill_ids[0])).toEqual(['B', 'C', 'B']);
    expect(studyPlan([], 7)).toEqual([]);
  });

  it('computes the normal curve', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 5);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);
  });
});
