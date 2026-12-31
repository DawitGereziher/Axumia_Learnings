import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { promises as fs } from 'fs';
import { PrismaService } from '../prisma/prisma.service';
import { listZip, PackageError } from '../packages/zip-reader';
import { makeZip } from '../packages/zip-writer';
import { checkedQuestion, QuizService } from './quiz.service';
import {
  exportFiles,
  importFiles,
  LIMITS,
  QtiError,
  QtiQuestion,
  QtiSkipped,
} from './qti';

/** QTI files are small: 20 MB covers hundreds of items with feedback. */
export const MAX_QTI_BYTES = 20 * 1024 * 1024;

/** Question bank exchange with other platforms in QTI 3.0 (phase 5, I-04). */
@Injectable()
export class QtiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly quizzes: QuizService,
  ) {}

  /** The quiz as a QTI 3.0 content package. */
  async exportQuiz(
    userId: string,
    quizId: string,
  ): Promise<{ filename: string; zip: Buffer }> {
    await this.quizzes.assertOwnsQuiz(quizId, userId);
    const quiz = await this.prisma.quiz.findUnique({
      where: { id: quizId },
      include: { questions: { orderBy: { position: 'asc' } } },
    });
    if (!quiz) throw new NotFoundException('Quiz not found');
    const files = exportFiles(
      { id: quiz.id, title: quiz.title },
      quiz.questions.map((q) => ({
        id: q.id,
        question: q.question,
        type: q.type as QtiQuestion['type'],
        options: q.options,
        correct: q.correct,
        accepted_answers: q.accepted_answers,
        explanation: q.explanation,
        points: q.points,
      })),
    );
    const zip = makeZip(
      files.map((f) => ({ name: f.name, data: Buffer.from(f.data, 'utf8') })),
      { deflate: true },
    );
    const slug = quiz.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60);
    return { filename: `${slug || 'quiz'}-qti3.zip`, zip };
  }

  /**
   * Adds the questions in a QTI 3.0 or 2.1 file (a content package zip or one item XML) to the
   * end of the quiz. Questions Axumia can't represent are listed back, not guessed at.
   */
  async importFile(
    userId: string,
    quizId: string,
    filePath: string,
  ): Promise<{ imported: number; skipped: QtiSkipped[] }> {
    await this.quizzes.assertOwnsQuiz(quizId, userId);
    const head = Buffer.alloc(4);
    const handle = await fs.open(filePath, 'r');
    try {
      await handle.read(head, 0, 4, 0);
    } finally {
      await handle.close();
    }
    let texts: Map<string, string>;
    try {
      if (head.readUInt32LE(0) === 0x04034b50) {
        const listing = await listZip(
          filePath,
          (p) => p.toLowerCase().endsWith('.xml'),
          {
            maxTotalBytes: 100 * 1024 * 1024,
          },
        );
        texts = listing.texts;
      } else {
        texts = new Map([['item.xml', await fs.readFile(filePath, 'utf8')]]);
      }
      return await this.store(quizId, importFiles(texts));
    } catch (err) {
      if (err instanceof QtiError || err instanceof PackageError) {
        throw new BadRequestException({
          statusCode: 400,
          code: err.code,
          message: err.message,
        });
      }
      throw err;
    }
  }

  private async store(
    quizId: string,
    parsed: ReturnType<typeof importFiles>,
  ): Promise<{ imported: number; skipped: QtiSkipped[] }> {
    const skipped = [...parsed.skipped];
    const rows: {
      question: string;
      type: string;
      options: string[];
      correct: string;
      accepted_answers: string[];
      explanation: string | null;
      points: number;
    }[] = [];
    for (const q of parsed.questions) {
      try {
        rows.push({ ...q, ...checkedQuestion(q) });
      } catch (err) {
        skipped.push({
          file: '',
          identifier: null,
          reason: `${q.question.slice(0, 60)}: ${(err as Error).message}`,
        });
      }
    }
    if (rows.length === 0) return { imported: 0, skipped };
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.quizQuestion.count({ where: { quiz_id: quizId } });
      if (count + rows.length > LIMITS.items) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'TOO_MANY_ITEMS',
          message: `A quiz can hold at most ${LIMITS.items} questions.`,
        });
      }
      const last = await tx.quizQuestion.findFirst({
        where: { quiz_id: quizId },
        orderBy: { position: 'desc' },
        select: { position: true },
      });
      const start = (last?.position ?? -1) + 1;
      await tx.quizQuestion.createMany({
        data: rows.map((r, i) => ({
          ...r,
          quiz_id: quizId,
          position: start + i,
        })),
      });
      return { imported: rows.length, skipped };
    });
  }
}
