/**
 * The AI provider behind the tutor and co-pilot (phase B, docs/AI_TUTOR.md).
 *
 * AI_PROVIDER picks it: `mock` (the default, no network, deterministic answers built from the
 * course text), `anthropic` (Messages API) or `openai` (any OpenAI-compatible chat API, set
 * AI_BASE_URL). A live provider also needs AI_API_KEY and AI_MODEL, and runs only when
 * AI_DATA_TRANSFER_APPROVED=true: sending learner questions to a provider abroad needs legal
 * sign-off first, so without it the platform stays on the mock.
 */
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Passage, tokens } from './retrieval';

export type AiPurpose =
  'tutor' | 'questions' | 'summary' | 'translate' | 'grade';

export interface AiMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiRequest {
  purpose: AiPurpose;
  system: string;
  messages: AiMessage[];
  maxTokens: number;
  /** What the mock builds its answer from; never sent anywhere. */
  hints?: {
    passages?: Passage[];
    hintOnly?: boolean;
    locale?: 'am' | 'en';
    sourceText?: string;
    count?: number;
    question?: { stem: string; correct: string; accepted: string[] };
    answer?: string;
  };
}

export interface AiResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

export interface AiProvider {
  readonly name: string;
  readonly live: boolean;
  complete(req: AiRequest): Promise<AiResult>;
}

/** Rough token count (about four characters each) for the mock and for budgeting. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

// ── Mock ─────────────────────────────────────────────────────────────────────

function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?።])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.split(' ').length >= 5);
}

export class MockProvider implements AiProvider {
  readonly name = 'mock';
  readonly live = false;

  complete(req: AiRequest): Promise<AiResult> {
    const text = this.answer(req);
    const input = estimateTokens(
      req.system + req.messages.map((m) => m.content).join(' '),
    );
    return Promise.resolve({
      text,
      inputTokens: input,
      outputTokens: estimateTokens(text),
    });
  }

  private answer(req: AiRequest): string {
    const h = req.hints ?? {};
    const am = h.locale === 'am';
    switch (req.purpose) {
      case 'tutor': {
        const p = h.passages ?? [];
        if (p.length === 0) {
          return am
            ? 'ይህን በዚህ ኮርስ ትምህርቶች ውስጥ አላገኘሁትም። ጥያቄዎን በሌላ መንገድ ይጠይቁ ወይም አስተማሪዎን ይጠይቁ።'
            : "I couldn't find this in the course lessons. Try asking another way, or ask your instructor.";
        }
        const asked = new Set(
          tokens(req.messages[req.messages.length - 1]?.content ?? ''),
        );
        const best = (text: string) => {
          const list = sentences(text);
          if (list.length === 0) return text.slice(0, 240);
          let at = 0;
          let score = -1;
          list.forEach((s, i) => {
            const n = tokens(s).filter((t) => asked.has(t)).length;
            if (n > score) [at, score] = [i, n];
          });
          // The best sentence and the one after it, which usually finishes the thought
          return list.slice(at, at + 2).join(' ');
        };
        const first = best(p[0].text);
        if (h.hintOnly) {
          return am
            ? `ፍንጭ፦ "${p[0].lesson_title}" የሚለውን ትምህርት እንደገና ይመልከቱ። በተለይ ይህን ክፍል ያስቡበት፦ ${first} [1]`
            : `Here's a hint rather than the answer: look again at "${p[0].lesson_title}", especially this part: ${first} [1]`;
        }
        const more = p
          .slice(1, 3)
          .map((x, i) => `${best(x.text)} [${i + 2}]`)
          .join(' ');
        return am
          ? `በ"${p[0].lesson_title}" መሠረት፦ ${first} [1] ${more}`.trim()
          : `According to "${p[0].lesson_title}": ${first} [1] ${more}`.trim();
      }
      case 'summary': {
        const s = sentences(h.sourceText ?? '').slice(0, 4);
        return s.length ? s.map((x) => `- ${x}`).join('\n') : '- (no text)';
      }
      case 'translate':
        // The mock can't translate: it returns the text unchanged, marked for a human.
        return h.sourceText ?? '';
      case 'questions':
        return JSON.stringify(clozeQuestions(h.sourceText ?? '', h.count ?? 3));
      case 'grade': {
        const q = h.question;
        const a = (h.answer ?? '').toLowerCase().trim();
        const keys = q
          ? [q.correct, ...q.accepted].map((k) => k.toLowerCase())
          : [];
        const hit = keys.some(
          (k) => k && (a.includes(k) || k.includes(a)) && a.length >= 2,
        );
        return JSON.stringify({
          verdict: hit ? 'likely_correct' : 'unsure',
          feedback: hit
            ? 'The answer contains the expected idea.'
            : 'The answer does not match the expected wording. Check whether the meaning is right.',
        });
      }
    }
  }
}

/** Fill-in-the-blank questions from lesson text: the mock's stand-in for drafted questions. */
export function clozeQuestions(text: string, count: number) {
  const all: string[] = text.match(/[\p{L}][\p{L}'-]{5,}/gu) ?? [];
  const words = [...new Set(all)];
  const out: {
    type: 'multiple_choice';
    stem: string;
    options: string[];
    correct: string;
    explanation: string;
  }[] = [];
  for (const s of sentences(text)) {
    if (out.length >= count) break;
    const inSentence: string[] = s.match(/[\p{L}][\p{L}'-]{5,}/gu) ?? [];
    const key = [...inSentence].sort((a, b) => b.length - a.length)[0];
    if (!key) continue;
    const others = words
      .filter((w) => w !== key)
      .slice(out.length * 3, out.length * 3 + 3);
    if (others.length < 3) continue;
    const options = [key, ...others].sort();
    out.push({
      type: 'multiple_choice',
      stem: s.replace(key, '_____'),
      options,
      correct: String(options.indexOf(key)),
      explanation: s,
    });
  }
  return out;
}

// ── Live providers ───────────────────────────────────────────────────────────

const TIMEOUT_MS = 30_000;

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<Record<string, unknown>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      throw new ServiceUnavailableException(
        `The AI service answered ${res.status}`,
      );
    }
    return (await res.json()) as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ServiceUnavailableException) throw err;
    throw new ServiceUnavailableException(
      'The AI service could not be reached',
    );
  } finally {
    clearTimeout(timer);
  }
}

export class AnthropicProvider implements AiProvider {
  readonly name = 'anthropic';
  readonly live = true;
  constructor(
    private readonly key: string,
    private readonly model: string,
    private readonly baseUrl = 'https://api.anthropic.com',
  ) {}

  async complete(req: AiRequest): Promise<AiResult> {
    const json = await postJson(
      `${this.baseUrl.replace(/\/+$/, '')}/v1/messages`,
      { 'x-api-key': this.key, 'anthropic-version': '2023-06-01' },
      {
        model: this.model,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: req.messages,
      },
    );
    const content = (json.content as { type: string; text?: string }[]) ?? [];
    const usage = (json.usage as Record<string, number>) ?? {};
    return {
      text: content
        .filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join(''),
      inputTokens: usage.input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
    };
  }
}

export class OpenAiCompatibleProvider implements AiProvider {
  readonly name = 'openai';
  readonly live = true;
  constructor(
    private readonly key: string,
    private readonly model: string,
    private readonly baseUrl: string,
  ) {}

  async complete(req: AiRequest): Promise<AiResult> {
    const json = await postJson(
      `${this.baseUrl.replace(/\/+$/, '')}/chat/completions`,
      { authorization: `Bearer ${this.key}` },
      {
        model: this.model,
        max_tokens: req.maxTokens,
        messages: [{ role: 'system', content: req.system }, ...req.messages],
      },
    );
    const choice = (json.choices as { message?: { content?: string } }[])?.[0];
    const usage = (json.usage as Record<string, number>) ?? {};
    return {
      text: choice?.message?.content ?? '',
      inputTokens: usage.prompt_tokens ?? 0,
      outputTokens: usage.completion_tokens ?? 0,
    };
  }
}

export interface ProviderChoice {
  provider: AiProvider;
  /** Why a live provider was asked for but the mock is used */
  held_back: null | 'not_configured' | 'transfer_not_approved';
}

export function chooseProvider(config: ConfigService): ProviderChoice {
  const kind = (config.get<string>('AI_PROVIDER') ?? 'mock').toLowerCase();
  if (kind === 'mock') return { provider: new MockProvider(), held_back: null };
  const key = config.get<string>('AI_API_KEY') ?? '';
  const model = config.get<string>('AI_MODEL') ?? '';
  const base = config.get<string>('AI_BASE_URL') ?? '';
  const log = new Logger('AiProvider');
  if (!key || !model || (kind === 'openai' && !base)) {
    log.warn(
      `AI_PROVIDER=${kind} needs AI_API_KEY and AI_MODEL (and AI_BASE_URL for openai); using the mock`,
    );
    return { provider: new MockProvider(), held_back: 'not_configured' };
  }
  if (config.get<string>('AI_DATA_TRANSFER_APPROVED') !== 'true') {
    log.warn(
      'AI_DATA_TRANSFER_APPROVED is not true; using the mock (see docs/AI_TUTOR.md)',
    );
    return { provider: new MockProvider(), held_back: 'transfer_not_approved' };
  }
  if (kind === 'anthropic') {
    return {
      provider: new AnthropicProvider(key, model, base || undefined),
      held_back: null,
    };
  }
  if (kind === 'openai') {
    return {
      provider: new OpenAiCompatibleProvider(key, model, base),
      held_back: null,
    };
  }
  log.warn(`Unknown AI_PROVIDER=${kind}; using the mock`);
  return { provider: new MockProvider(), held_back: 'not_configured' };
}
