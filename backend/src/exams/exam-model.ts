/**
 * Grade 12 mock exams (phase C, docs/EXAMS.md): pure parts, so they are easy to test.
 *
 * - drawQuestions: picks a blueprint's questions per skill, avoiding ones seen before.
 * - predictScore: expected percentage from mastery, blended with recent mock results.
 * - studyPlan: the skills that would raise the score most, spread over the coming days.
 */

export interface Section {
  skill_id: string;
  count: number;
}

export interface PoolQuestion {
  id: string;
  skill_id: string | null;
}

/** Fisher–Yates with an injectable random source for tests. */
export function shuffle<T>(items: readonly T[], rand = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Draws `total` questions: each section's count from its skill subtree (`subtree` maps a
 * section's skill to every skill under it), then the rest from the whole pool. Questions the
 * learner has seen are used only when there are not enough new ones.
 */
export function drawQuestions(
  pool: PoolQuestion[],
  sections: Section[],
  subtree: Map<string, Set<string>>,
  total: number,
  seen: Set<string>,
  rand = Math.random,
): string[] {
  const used = new Set<string>();
  const out: string[] = [];
  const take = (candidates: PoolQuestion[], n: number) => {
    const fresh = shuffle(
      candidates.filter((q) => !used.has(q.id) && !seen.has(q.id)),
      rand,
    );
    const old = shuffle(
      candidates.filter((q) => !used.has(q.id) && seen.has(q.id)),
      rand,
    );
    for (const q of [...fresh, ...old]) {
      if (n <= 0 || out.length >= total) break;
      used.add(q.id);
      out.push(q.id);
      n--;
    }
  };
  for (const s of sections) {
    const skills = subtree.get(s.skill_id) ?? new Set([s.skill_id]);
    take(
      pool.filter((q) => q.skill_id && skills.has(q.skill_id)),
      s.count,
    );
  }
  take(pool, total - out.length);
  return out;
}

export interface SkillState {
  skill_id: string;
  p_known: number;
  attempts: number;
}

const GUESS = 0.25;
const SLIP = 0.1;

/** Chance of answering a question on a skill right, from the chance the skill is known. */
export function pCorrect(pKnown: number): number {
  return pKnown * (1 - SLIP) + (1 - pKnown) * GUESS;
}

export interface Prediction {
  /** Expected percentage, 0–100 */
  percent: number;
  low: number;
  high: number;
  /** low: little evidence yet; medium; high: many answers and at least one mock */
  confidence: 'low' | 'medium' | 'high';
  pass_chance: number;
  evidence_answers: number;
  mocks_used: number;
}

/**
 * Expected score. Each section counts by its share of the questions; the skill's chance of a
 * right answer comes from mastery (an untouched skill counts as unknown). With past mocks, the
 * last three results weigh 60% and mastery 40%.
 */
export function predictScore(opts: {
  sections: Section[];
  questionCount: number;
  states: Map<string, SkillState>;
  pInit: number;
  recentMocks: number[];
  passPercent: number;
}): Prediction {
  const total = opts.sections.reduce((n, s) => n + s.count, 0);
  let expected = 0;
  let evidence = 0;
  for (const s of opts.sections) {
    const st = opts.states.get(s.skill_id);
    expected += s.count * pCorrect(st ? st.p_known : opts.pInit);
    evidence += st?.attempts ?? 0;
  }
  const fromMastery =
    total > 0 ? (expected / total) * 100 : pCorrect(opts.pInit) * 100;
  const mocks = opts.recentMocks.slice(0, 3);
  const mockAvg = mocks.length
    ? mocks.reduce((a, b) => a + b, 0) / mocks.length
    : null;
  const percent =
    mockAvg === null ? fromMastery : 0.6 * mockAvg + 0.4 * fromMastery;

  const p = Math.min(0.99, Math.max(0.01, percent / 100));
  const n = Math.max(1, opts.questionCount);
  // Sampling spread of one sitting, widened when evidence is thin
  const spread = 1.96 * Math.sqrt((p * (1 - p)) / n) * 100;
  const thin = evidence < 20 && mocks.length === 0;
  const margin = spread + (thin ? 15 : mocks.length ? 3 : 8);
  const confidence: Prediction['confidence'] = thin
    ? 'low'
    : mocks.length > 0 && evidence >= 50
      ? 'high'
      : 'medium';
  // Normal approximation of the chance to reach the pass mark
  const sd = Math.max(1, margin / 1.96);
  const z = (percent - opts.passPercent) / sd;
  return {
    percent: round1(percent),
    low: round1(Math.max(0, percent - margin)),
    high: round1(Math.min(100, percent + margin)),
    confidence,
    pass_chance: round2(normalCdf(z)),
    evidence_answers: evidence,
    mocks_used: mocks.length,
  };
}

export interface PlanDay {
  day: number;
  skill_ids: string[];
  questions: number;
}

export interface Weak {
  skill_id: string;
  /** Percentage points the score would gain if this skill were mastered */
  gain: number;
  p_known: number;
}

/** Skills ordered by how much mastering them would add to the score. */
export function weakestSkills(
  sections: Section[],
  states: Map<string, SkillState>,
  pInit: number,
  limit = 6,
): Weak[] {
  const total = sections.reduce((n, s) => n + s.count, 0) || 1;
  return sections
    .map((s) => {
      const pk = states.get(s.skill_id)?.p_known ?? pInit;
      const gain = (s.count / total) * (pCorrect(0.95) - pCorrect(pk)) * 100;
      return {
        skill_id: s.skill_id,
        gain: round1(Math.max(0, gain)),
        p_known: round2(pk),
      };
    })
    .filter((w) => w.gain > 0.2)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, limit);
}

/**
 * A plan for the next `days` days: the weakest skills first, two a day, cycling back to the
 * top ones so the biggest gaps come up more than once.
 */
export function studyPlan(weak: Weak[], days = 7, perDay = 2): PlanDay[] {
  if (weak.length === 0) return [];
  const plan: PlanDay[] = [];
  let i = 0;
  for (let d = 1; d <= days; d++) {
    const ids: string[] = [];
    for (let k = 0; k < Math.min(perDay, weak.length); k++) {
      ids.push(weak[i % weak.length].skill_id);
      i++;
    }
    plan.push({ day: d, skill_ids: [...new Set(ids)], questions: 15 });
  }
  return plan;
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + (0.3275911 * Math.abs(z)) / Math.SQRT2);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
