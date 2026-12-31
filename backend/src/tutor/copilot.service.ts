import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { parseWebVtt, toWebVtt } from '../text-tracks/text-track';
import { clozeQuestions } from './ai-provider';
import {
  GRADE_SYSTEM,
  QUESTIONS_SYSTEM,
  SUMMARY_SYSTEM,
  TRANSLATE_SYSTEM,
} from './prompts';
import { TutorService, vttText } from './tutor.service';

const MAX_SOURCE_CHARS = 24_000;

export interface DraftQuestion {
  type: 'multiple_choice';
  stem: string;
  options: string[];
  correct: string;
  explanation: string;
}

/** Keeps only well-formed questions from whatever the model returned. */
export function parseQuestions(text: string, max: number): DraftQuestion[] {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: DraftQuestion[] = [];
  for (const q of raw as Record<string, unknown>[]) {
    const options = Array.isArray(q?.options)
      ? (q.options as unknown[]).filter(
          (o): o is string => typeof o === 'string',
        )
      : [];
    const correct =
      typeof q?.correct === 'string' || typeof q?.correct === 'number'
        ? String(q.correct)
        : '';
    const idx = Number(correct);
    if (
      typeof q?.stem !== 'string' ||
      !q.stem.trim() ||
      options.length < 2 ||
      options.length > 6 ||
      !Number.isInteger(idx) ||
      idx < 0 ||
      idx >= options.length
    ) {
      continue;
    }
    out.push({
      type: 'multiple_choice',
      stem: q.stem.trim().slice(0, 2000),
      options: options.map((o) => o.trim().slice(0, 500)),
      correct: String(idx),
      explanation:
        typeof q.explanation === 'string' ? q.explanation.slice(0, 2000) : '',
    });
    if (out.length >= max) break;
  }
  return out;
}

export function parseVerdict(text: string): {
  verdict: 'likely_correct' | 'likely_wrong' | 'unsure';
  feedback: string;
} {
  try {
    const j = JSON.parse(
      text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1),
    ) as {
      verdict?: string;
      feedback?: string;
    };
    const verdict =
      j.verdict === 'likely_correct' || j.verdict === 'likely_wrong'
        ? j.verdict
        : 'unsure';
    return { verdict, feedback: String(j.feedback ?? '').slice(0, 600) };
  } catch {
    return { verdict: 'unsure', feedback: '' };
  }
}

/**
 * Instructor co-pilot (phase B): drafts questions, summaries, Amharic captions and grading
 * suggestions from a lesson's own text. Everything is a draft the instructor reviews and
 * saves through the normal editors; nothing here changes a course by itself.
 */
@Injectable()
export class CopilotService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tutor: TutorService,
  ) {}

  private async lessonForEditor(lessonId: string, userId: string) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: {
        id: true,
        title: true,
        description: true,
        course: { select: { instructor: { select: { user_id: true } } } },
        textTracks: {
          select: { id: true, kind: true, language: true, body: true },
        },
      },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    if (lesson.course.instructor.user_id !== userId) {
      const me = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      });
      if (me?.role !== 'admin')
        throw new ForbiddenException('You do not own this lesson');
    }
    return lesson;
  }

  private lessonText(
    lesson: Awaited<ReturnType<CopilotService['lessonForEditor']>>,
  ) {
    const transcript = lesson.textTracks.find((t) => t.kind === 'transcript');
    const captions = lesson.textTracks.find(
      (t) => t.kind !== 'transcript' && t.language.startsWith('en'),
    );
    const parts = [lesson.title, lesson.description ?? ''];
    if (transcript) parts.push(transcript.body);
    else if (captions) parts.push(vttText(captions.body));
    const text = parts.join('\n').trim();
    if (text.split(/\s+/).length < 30) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: 'LESSON_TOO_SHORT',
        message:
          'Add a description, transcript or captions to this lesson first.',
      });
    }
    return text.slice(0, MAX_SOURCE_CHARS);
  }

  async questions(lessonId: string, userId: string, count = 5) {
    const lesson = await this.lessonForEditor(lessonId, userId);
    const text = this.lessonText(lesson);
    const res = await this.tutor.run(userId, 'copilot', {
      purpose: 'questions',
      system: QUESTIONS_SYSTEM,
      messages: [
        {
          role: 'user',
          content: `Write ${count} questions.\n\nLesson text:\n${text}`,
        },
      ],
      maxTokens: 2000,
      hints: { sourceText: text, count },
    });
    let drafts = parseQuestions(res.text, count);
    if (drafts.length === 0 && !this.tutor.provider.live) {
      drafts = clozeQuestions(text, count);
    }
    return { live: this.tutor.provider.live, drafts };
  }

  async summary(lessonId: string, userId: string) {
    const lesson = await this.lessonForEditor(lessonId, userId);
    const text = this.lessonText(lesson);
    const res = await this.tutor.run(userId, 'copilot', {
      purpose: 'summary',
      system: SUMMARY_SYSTEM,
      messages: [{ role: 'user', content: text }],
      maxTokens: 600,
      hints: { sourceText: text },
    });
    return { live: this.tutor.provider.live, draft: res.text.trim() };
  }

  /** Amharic captions drafted from the lesson's English captions, cue by cue. */
  async translateCaptions(lessonId: string, userId: string) {
    const lesson = await this.lessonForEditor(lessonId, userId);
    const source = lesson.textTracks.find(
      (t) =>
        (t.kind === 'captions' || t.kind === 'subtitles') &&
        t.language.startsWith('en'),
    );
    if (!source) {
      throw new BadRequestException(
        'This lesson has no English captions to translate',
      );
    }
    const cues = parseWebVtt(source.body);
    const res = await this.tutor.run(userId, 'copilot', {
      purpose: 'translate',
      system: TRANSLATE_SYSTEM,
      messages: [
        { role: 'user', content: source.body.slice(0, MAX_SOURCE_CHARS) },
      ],
      maxTokens: 4000,
      hints: { sourceText: source.body },
    });
    // Keep the original timings whatever the model did to them
    let translated: string[] = [];
    try {
      translated = parseWebVtt(res.text).map((c) => c.text);
    } catch {
      translated = [];
    }
    const ok = translated.length === cues.length;
    const vtt = toWebVtt(
      cues.map((c, i) => ({ ...c, text: ok ? translated[i] : c.text })),
    );
    return {
      live: this.tutor.provider.live,
      language: 'am',
      vtt,
      translated: ok && this.tutor.provider.live,
      cue_count: cues.length,
    };
  }

  /** A suggestion on one written answer; the instructor decides. */
  async gradeSuggestion(
    userId: string,
    dto: { question_id: string; answer: string },
  ) {
    const q = await this.prisma.quizQuestion.findUnique({
      where: { id: dto.question_id },
      select: {
        id: true,
        type: true,
        question: true,
        correct: true,
        accepted_answers: true,
        quiz: {
          select: {
            lesson: {
              select: {
                course: {
                  select: { instructor: { select: { user_id: true } } },
                },
              },
            },
          },
        },
      },
    });
    if (!q) throw new NotFoundException('Question not found');
    if (q.quiz.lesson.course.instructor.user_id !== userId) {
      const me = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      });
      if (me?.role !== 'admin')
        throw new ForbiddenException('You do not own this question');
    }
    if (q.type !== 'text') {
      throw new BadRequestException('Suggestions are for written answers only');
    }
    const accepted = q.accepted_answers ?? [];
    const res = await this.tutor.run(userId, 'grading', {
      purpose: 'grade',
      system: GRADE_SYSTEM,
      messages: [
        {
          role: 'user',
          content: `Question: ${q.question}\nExpected answer: ${q.correct}\nAlso accepted: ${accepted.join('; ') || '(none)'}\nLearner's answer: ${dto.answer}`,
        },
      ],
      maxTokens: 300,
      hints: {
        question: { stem: q.question, correct: q.correct, accepted },
        answer: dto.answer,
      },
    });
    return { live: this.tutor.provider.live, ...parseVerdict(res.text) };
  }
}
