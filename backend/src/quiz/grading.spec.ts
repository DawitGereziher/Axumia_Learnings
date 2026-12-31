import {
  hasPassed,
  isAnswerCorrect,
  mayReviewAnswers,
  normaliseAnswer,
  planAttempt,
  PlanQuestion,
  questionKeyError,
  scorePercent,
  shuffled,
  textMatches,
  displayedOptions,
  originalOptionIndex,
  parseSelection,
} from './grading';
import { shownCorrectAnswer } from './quiz-attempts.service';

/** Deterministic stand-in for crypto.randomInt: walks a fixed list. */
const seq = (values: number[]) => {
  let i = 0;
  return ((min: number, max?: number) => {
    const lo = max === undefined ? 0 : min;
    const hi = max === undefined ? min : max;
    const v = values[i++ % values.length];
    return lo + (v % (hi - lo));
  }) as unknown as typeof import('crypto').randomInt;
};

const q = (
  id: string,
  position: number,
  extra: Partial<PlanQuestion> = {},
): PlanQuestion => ({
  id,
  type: 'multiple_choice',
  options: ['a', 'b', 'c', 'd'],
  correct: '2',
  accepted_answers: [],
  points: 1,
  explanation: null,
  position,
  ...extra,
});

describe('grading', () => {
  describe('text answers', () => {
    it('ignores case, spacing, width and end punctuation, and nothing else', () => {
      expect(normaliseAnswer('  Addis   Ababa. ')).toBe('addis ababa');
      expect(textMatches('ＡＤＤＩＳ ababa', ['Addis Ababa'])).toBe(true);
      expect(textMatches('Addis Ababa city', ['Addis Ababa'])).toBe(false);
      expect(textMatches('Finfinne', ['Addis Ababa', 'Finfinne'])).toBe(true);
      expect(textMatches('   ', ['   '])).toBe(false);
    });
  });

  describe('choice answers', () => {
    const key = {
      type: 'multiple_choice',
      correct: '2',
      accepted: [],
      points: 1,
      explanation: null,
    };

    it('maps what the learner saw back to the original option', () => {
      // Learner saw options in the order c, a, d, b: position 0 is original 2
      expect(isAnswerCorrect(key, '0', [2, 0, 3, 1])).toBe(true);
      expect(isAnswerCorrect(key, '2', [2, 0, 3, 1])).toBe(false);
      expect(isAnswerCorrect(key, '2')).toBe(true);
    });

    it('rejects anything that is not an option index', () => {
      for (const bad of ['', 'c', '-1', '1.0', '9', '2; drop']) {
        expect(isAnswerCorrect(key, bad, [2, 0, 3, 1])).toBe(false);
      }
    });
  });

  describe('scores', () => {
    it('rounds down and passes only at or above the mark', () => {
      expect(scorePercent(2, 3)).toBe(66);
      expect(scorePercent(0, 0)).toBe(0);
      expect(hasPassed(139, 200, 70)).toBe(false); // 69.5%
      expect(hasPassed(140, 200, 70)).toBe(true);
      expect(hasPassed(0, 0, 0)).toBe(false);
    });
  });

  describe('review modes', () => {
    it('shows answers only when the quiz settings allow', () => {
      expect(mayReviewAnswers('after_each_attempt', false, 2)).toBe(true);
      expect(mayReviewAnswers('never', true, 0)).toBe(false);
      expect(mayReviewAnswers('after_passing', false, 0)).toBe(false);
      expect(mayReviewAnswers('after_passing', true, 1)).toBe(true);
      expect(mayReviewAnswers('after_last_attempt', false, 1)).toBe(false);
      expect(mayReviewAnswers('after_last_attempt', false, 0)).toBe(true);
      expect(mayReviewAnswers('after_last_attempt', false, null)).toBe(false);
    });
  });

  describe('attempt plans', () => {
    const pool = [q('q3', 3), q('q1', 1), q('q2', 2), q('q4', 4)];

    it('keeps authoring order and every question by default', () => {
      const plan = planAttempt(pool, {
        questions_per_attempt: null,
        shuffle_questions: false,
        shuffle_options: false,
      });
      expect(plan.questionIds).toEqual(['q1', 'q2', 'q3', 'q4']);
      expect(plan.optionOrders).toEqual({});
      expect(Object.keys(plan.answerKey).sort()).toEqual([
        'q1',
        'q2',
        'q3',
        'q4',
      ]);
    });

    it('draws a subset, in authoring order unless shuffling', () => {
      const plan = planAttempt(
        pool,
        {
          questions_per_attempt: 2,
          shuffle_questions: false,
          shuffle_options: false,
        },
        seq([3, 1, 2, 0]),
      );
      expect(plan.questionIds).toHaveLength(2);
      const positions = plan.questionIds.map((id) => Number(id.slice(1)));
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
      expect(Object.keys(plan.answerKey).sort()).toEqual(
        [...plan.questionIds].sort(),
      );
    });

    it('shuffles options as a permutation and only for multiple choice', () => {
      const plan = planAttempt(
        [
          q('a', 1),
          q('b', 2, {
            type: 'true_false',
            options: ['True', 'False'],
            correct: '0',
          }),
        ],
        {
          questions_per_attempt: null,
          shuffle_questions: false,
          shuffle_options: true,
        },
        seq([1, 2, 0, 1]),
      );
      expect([...plan.optionOrders.a].sort()).toEqual([0, 1, 2, 3]);
      expect(plan.optionOrders.b).toBeUndefined();
      expect(
        displayedOptions(['a', 'b', 'c', 'd'], plan.optionOrders.a).sort(),
      ).toEqual(['a', 'b', 'c', 'd']);
    });

    it('snapshots the answer key so later edits do not change grading', () => {
      const question = q('x', 1);
      const plan = planAttempt([question], {
        questions_per_attempt: null,
        shuffle_questions: false,
        shuffle_options: false,
      });
      question.correct = '0';
      expect(plan.answerKey.x.correct).toBe('2');
    });

    it('shuffled returns a permutation without changing the input', () => {
      const input = [1, 2, 3, 4, 5];
      const out = shuffled(input);
      expect(out.sort()).toEqual([1, 2, 3, 4, 5]);
      expect(input).toEqual([1, 2, 3, 4, 5]);
    });
  });

  describe('question checks', () => {
    it('validates answer keys against the question type', () => {
      expect(
        questionKeyError({ type: 'essay', options: [], correct: '' }),
      ).toBe('Unknown question type');
      expect(
        questionKeyError({
          type: 'multiple_choice',
          options: ['a'],
          correct: '0',
        }),
      ).toMatch(/two options/);
      expect(
        questionKeyError({
          type: 'multiple_choice',
          options: ['a', 'b'],
          correct: '2',
        }),
      ).toMatch(/one of the options/);
      expect(
        questionKeyError({ type: 'true_false', options: [], correct: '1' }),
      ).toBeNull();
      expect(
        questionKeyError({
          type: 'text',
          options: [],
          correct: ' ',
          accepted_answers: [],
        }),
      ).toMatch(/accepted answer/);
      expect(
        questionKeyError({
          type: 'text',
          options: [],
          correct: '',
          accepted_answers: ['Axum'],
        }),
      ).toBeNull();
    });
  });
});

describe('choose all that apply (part 19)', () => {
  const key = {
    type: 'multiple_select',
    correct: '0,2',
    accepted: [],
    points: 1,
    explanation: null,
  };

  it('needs exactly the right set, in any order', () => {
    expect(isAnswerCorrect(key, '0,2')).toBe(true);
    expect(isAnswerCorrect(key, '2, 0')).toBe(true);
    expect(isAnswerCorrect(key, '0')).toBe(false);
    expect(isAnswerCorrect(key, '0,1,2')).toBe(false);
    expect(isAnswerCorrect(key, '')).toBe(false);
    expect(isAnswerCorrect(key, 'a,b')).toBe(false);
  });

  it('maps shuffled options back before comparing', () => {
    // The learner saw options in the order 2, 0, 1
    expect(isAnswerCorrect(key, '0,1', [2, 0, 1])).toBe(true);
    expect(isAnswerCorrect(key, '0,2', [2, 0, 1])).toBe(false);
    expect(isAnswerCorrect(key, '0,5', [2, 0, 1])).toBe(false);
    expect(originalOptionIndex('1,0', [2, 0, 1])).toBe('0,2');
  });

  it('checks the answer key', () => {
    const q = { type: 'multiple_select', options: ['a', 'b', 'c'] };
    expect(questionKeyError({ ...q, correct: '0,2' })).toBeNull();
    expect(questionKeyError({ ...q, correct: '' })).toBe(
      'Choose at least one right answer',
    );
    expect(questionKeyError({ ...q, correct: '0,3' })).toBe(
      'Every right answer must be one of the options',
    );
    expect(parseSelection('3, 1,3')).toEqual([1, 3]);
  });
});

describe('right answers as the learner saw them (part 19)', () => {
  const entry = (type: string, correct: string) => ({
    type,
    correct,
    accepted: [],
    points: 1,
    explanation: null,
  });

  it('maps a shuffled set back to the shown positions', () => {
    expect(shownCorrectAnswer(entry('multiple_select', '0,2'), [2, 0, 1])).toBe(
      '0,1',
    );
    expect(shownCorrectAnswer(entry('multiple_choice', '2'), [2, 0, 1])).toBe(
      '0',
    );
    expect(shownCorrectAnswer(entry('multiple_select', '0,2'))).toBe('0,2');
    expect(shownCorrectAnswer(entry('text', 'Addis Ababa'), [1, 0])).toBe(
      'Addis Ababa',
    );
  });
});
