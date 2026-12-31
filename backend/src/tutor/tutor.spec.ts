import { ConfigService } from '@nestjs/config';
import { chooseProvider, clozeQuestions, MockProvider } from './ai-provider';
import { detectLocale, redactPii, screenInput, titleFrom } from './guardrails';
import { chunk, rank, tokens } from './retrieval';
import { parseQuestions, parseVerdict } from './copilot.service';
import { usageDay, vttText } from './tutor.service';

const lesson = (id: string, title: string, text: string) => ({
  lesson_id: id,
  lesson_title: title,
  text,
});

describe('tutor guardrails', () => {
  it('removes phone numbers, emails and long numbers before anything is sent', () => {
    const out = redactPii(
      'Call me on 0911 234 567 or +251 911234567, mail abebe@example.com, account 1000123456789',
    );
    expect(out).not.toMatch(/\d{6,}/);
    expect(out).toContain('[phone]');
    expect(out).toContain('[email]');
    expect(out).toContain('[number]');
    expect(redactPii('Grade 12 has 4 units from 2016')).toBe(
      'Grade 12 has 4 units from 2016',
    );
  });

  it('answers crisis words itself, refuses unsafe or personal asks, and turns answer-key asks into hints', () => {
    expect(screenInput('I want to die').kind).toBe('crisis');
    expect(screenInput('ራሴን ማጥፋት እፈልጋለሁ').kind).toBe('crisis');
    expect(screenInput('how to make a bomb')).toEqual({
      kind: 'refused',
      reason: 'unsafe',
    });
    expect(screenInput('what is my password')).toEqual({
      kind: 'refused',
      reason: 'personal',
    });
    expect(screenInput('give me the answers to the quiz').kind).toBe(
      'answer_request',
    );
    expect(screenInput('Why does a cell need ATP?').kind).toBe('ok');
  });

  it('tells Amharic from English by script', () => {
    expect(detectLocale('ፎቶሲንተሲስ ምንድን ነው?')).toBe('am');
    expect(detectLocale('What is photosynthesis?')).toBe('en');
    expect(detectLocale('123 ?')).toBe('en');
  });

  it('shortens long titles', () => {
    expect(titleFrom('a '.repeat(100)).length).toBeLessThanOrEqual(80);
  });
});

describe('tutor retrieval', () => {
  it('splits Amharic and English into words without stop words', () => {
    expect(tokens('What is the cell membrane?')).toEqual(['cell', 'membrane']);
    expect(tokens('ሴል ምንድን ነው።')).toEqual(['ሴል', 'ምንድን']);
  });

  it('chunks long text with overlap', () => {
    const text = Array.from({ length: 300 }, (_, i) => `w${i}`).join(' ');
    const parts = chunk(text, 120, 30);
    expect(parts.length).toBe(3);
    expect(parts[1].startsWith('w90 ')).toBe(true);
  });

  it('ranks the passage that shares the rare words first, and returns none for unrelated questions', () => {
    const passages = [
      lesson(
        'l1',
        'Cells',
        'The cell membrane controls what enters and leaves the cell.',
      ),
      lesson(
        'l2',
        'Energy',
        'Mitochondria make ATP, the energy money of the cell.',
      ),
      lesson(
        'l3',
        'Plants',
        'Photosynthesis turns light, water and carbon dioxide into sugar.',
      ),
    ];
    expect(rank('Where is ATP made?', passages)[0].lesson_id).toBe('l2');
    expect(rank('photosynthesis light', passages)[0].lesson_id).toBe('l3');
    expect(rank('football scores', passages)).toEqual([]);
  });
});

describe('AI provider', () => {
  it('uses the mock unless a live provider is fully set up and the data transfer is approved', () => {
    const cfg = (v: Record<string, string>) => new ConfigService(v);
    expect(chooseProvider(cfg({})).provider.live).toBe(false);
    expect(chooseProvider(cfg({ AI_PROVIDER: 'anthropic' })).held_back).toBe(
      'not_configured',
    );
    expect(
      chooseProvider(
        cfg({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'k', AI_MODEL: 'm' }),
      ).held_back,
    ).toBe('transfer_not_approved');
    const live = chooseProvider(
      cfg({
        AI_PROVIDER: 'anthropic',
        AI_API_KEY: 'k',
        AI_MODEL: 'm',
        AI_DATA_TRANSFER_APPROVED: 'true',
      }),
    );
    expect(live.provider.live).toBe(true);
    expect(live.held_back).toBeNull();
    expect(
      chooseProvider(
        cfg({
          AI_PROVIDER: 'openai',
          AI_API_KEY: 'k',
          AI_MODEL: 'm',
          AI_DATA_TRANSFER_APPROVED: 'true',
        }),
      ).held_back,
    ).toBe('not_configured');
  });

  it('mock answers from the course text, cites it, and gives hints when asked to', async () => {
    const mock = new MockProvider();
    const passages = [
      lesson(
        'l2',
        'Energy',
        'Mitochondria make ATP for the whole cell. Cells use it for work.',
      ),
    ];
    const answer = await mock.complete({
      purpose: 'tutor',
      system: '',
      messages: [{ role: 'user', content: 'ATP?' }],
      maxTokens: 100,
      hints: { passages },
    });
    expect(answer.text).toContain('[1]');
    expect(answer.text).toContain('Mitochondria');
    const hint = await mock.complete({
      purpose: 'tutor',
      system: '',
      messages: [],
      maxTokens: 100,
      hints: { passages, hintOnly: true },
    });
    expect(hint.text).toMatch(/hint/i);
    const none = await mock.complete({
      purpose: 'tutor',
      system: '',
      messages: [],
      maxTokens: 100,
      hints: { passages: [] },
    });
    expect(none.text).toMatch(/couldn't find/);
  });

  it('drafts fill-in-the-blank questions whose correct option is the missing word', () => {
    const text =
      'Photosynthesis happens inside chloroplasts of green leaves. Mitochondria release energy during respiration in every living cell. Glucose molecules store chemical energy for later use by organisms.';
    const qs = clozeQuestions(text, 2);
    expect(qs.length).toBeGreaterThan(0);
    for (const q of qs) {
      expect(q.stem).toContain('_____');
      expect(q.explanation).toContain(q.options[Number(q.correct)]);
    }
  });
});

describe('co-pilot parsing', () => {
  it('keeps only well-formed drafted questions', () => {
    const text = `Here you go:\n[{"stem":"2+2?","options":["3","4"],"correct":"1","explanation":"Add"},{"stem":"bad","options":["x"],"correct":"0"},{"stem":"Out of range","options":["a","b"],"correct":"5"}]`;
    const qs = parseQuestions(text, 5);
    expect(qs).toHaveLength(1);
    expect(qs[0]).toMatchObject({ stem: '2+2?', correct: '1' });
    expect(parseQuestions('no json', 5)).toEqual([]);
  });

  it('reads a grading verdict and falls back to unsure', () => {
    expect(
      parseVerdict('{"verdict":"likely_correct","feedback":"Good"}').verdict,
    ).toBe('likely_correct');
    expect(parseVerdict('{"verdict":"maybe"}').verdict).toBe('unsure');
    expect(parseVerdict('garbage').verdict).toBe('unsure');
  });
});

describe('tutor helpers', () => {
  it('counts usage by the day in Addis Ababa', () => {
    expect(usageDay(new Date('2030-01-01T22:00:00Z'))).toBe('2030-01-02');
    expect(usageDay(new Date('2030-01-01T20:00:00Z'))).toBe('2030-01-01');
  });

  it('reads caption text without timings', () => {
    const vtt =
      'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nHello <b>class</b>\n\n00:00:03.000 --> 00:00:04.000\nToday: cells';
    expect(vttText(vtt)).toBe('Hello class Today: cells');
  });
});
