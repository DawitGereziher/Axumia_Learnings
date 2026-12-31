import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { curriculumOrder } from './curriculum';

export interface GateLesson {
  id: string;
  course_id: string;
  is_free_preview?: boolean | null;
}

export interface BlockingQuiz {
  quiz_id: string;
  quiz_title: string;
  lesson_id: string;
  lesson_title: string;
}

/**
 * Server-side quiz gating (phase 4). A lesson opens only when every gating quiz on an
 * earlier published lesson has a passed attempt. The course page order decides "earlier".
 */
@Injectable()
export class LearningGateService {
  constructor(private readonly prisma: PrismaService) {}

  /** Gating quizzes before `lesson` that the learner has not passed yet. */
  async blockingQuizzes(
    userId: string,
    lesson: GateLesson,
  ): Promise<BlockingQuiz[]> {
    const [sections, lessons] = await Promise.all([
      this.prisma.courseSection.findMany({
        where: { course_id: lesson.course_id },
        select: { id: true, title: true, position: true },
      }),
      this.prisma.courseLesson.findMany({
        where: { course_id: lesson.course_id, is_published: true },
        select: {
          id: true,
          title: true,
          position: true,
          section_id: true,
          quiz: { select: { id: true, title: true, is_gating: true } },
        },
      }),
    ]);
    const ordered = curriculumOrder(sections, lessons);
    const index = ordered.findIndex((l) => l.id === lesson.id);
    if (index <= 0) return [];

    const gates = ordered
      .slice(0, index)
      .filter((l) => l.quiz?.is_gating)
      .map((l) => ({
        quiz_id: l.quiz!.id,
        quiz_title: l.quiz!.title,
        lesson_id: l.id,
        lesson_title: l.title,
      }));
    if (gates.length === 0) return [];

    const passed = await this.prisma.quizAttempt.findMany({
      where: {
        user_id: userId,
        quiz_id: { in: gates.map((g) => g.quiz_id) },
        status: 'submitted',
        passed: true,
      },
      select: { quiz_id: true },
      distinct: ['quiz_id'],
    });
    const passedSet = new Set(passed.map((p) => p.quiz_id));
    return gates.filter((g) => !passedSet.has(g.quiz_id));
  }

  /**
   * Throws when the lesson is still locked. Free previews and course staff (instructor or
   * admin) are never blocked; pass `isStaff` when the caller already knows.
   */
  async assertUnlocked(
    userId: string,
    lesson: GateLesson,
    isStaff = false,
  ): Promise<void> {
    if (isStaff || lesson.is_free_preview) return;
    const blocking = await this.blockingQuizzes(userId, lesson);
    if (blocking.length > 0) {
      const first = blocking[0];
      throw new ForbiddenException({
        statusCode: 403,
        code: 'LESSON_LOCKED',
        message: `Pass the quiz "${first.quiz_title}" in "${first.lesson_title}" to unlock this lesson`,
        blocking,
      });
    }
  }

  /**
   * Every published lesson that is still locked for the learner, in one pass: each lesson after
   * the first gating quiz they have not passed. Free previews stay open.
   */
  async lockedLessonIds(
    userId: string,
    courseId: string,
  ): Promise<Set<string>> {
    const [sections, lessons] = await Promise.all([
      this.prisma.courseSection.findMany({
        where: { course_id: courseId },
        select: { id: true, title: true, position: true },
      }),
      this.prisma.courseLesson.findMany({
        where: { course_id: courseId, is_published: true },
        select: {
          id: true,
          position: true,
          section_id: true,
          is_free_preview: true,
          quiz: { select: { id: true, is_gating: true } },
        },
      }),
    ]);
    const ordered = curriculumOrder(sections, lessons);
    const gatingIds = ordered
      .filter((l) => l.quiz?.is_gating)
      .map((l) => l.quiz!.id);
    const passed = gatingIds.length
      ? await this.prisma.quizAttempt.findMany({
          where: {
            user_id: userId,
            quiz_id: { in: gatingIds },
            status: 'submitted',
            passed: true,
          },
          select: { quiz_id: true },
          distinct: ['quiz_id'],
        })
      : [];
    const passedSet = new Set(passed.map((p) => p.quiz_id));

    const locked = new Set<string>();
    let blocked = false;
    for (const lesson of ordered) {
      if (blocked && !lesson.is_free_preview) locked.add(lesson.id);
      if (lesson.quiz?.is_gating && !passedSet.has(lesson.quiz.id))
        blocked = true;
    }
    return locked;
  }

  /** Gating quizzes among `lessonIds` that the learner has not passed (for certificates). */
  async unpassedGatingQuizzes(userId: string, lessonIds: string[]) {
    if (lessonIds.length === 0) return [];
    const quizzes = await this.prisma.quiz.findMany({
      where: { lesson_id: { in: lessonIds }, is_gating: true },
      select: { id: true, title: true },
    });
    if (quizzes.length === 0) return [];
    const passed = await this.prisma.quizAttempt.findMany({
      where: {
        user_id: userId,
        quiz_id: { in: quizzes.map((q) => q.id) },
        status: 'submitted',
        passed: true,
      },
      select: { quiz_id: true },
      distinct: ['quiz_id'],
    });
    const passedSet = new Set(passed.map((p) => p.quiz_id));
    return quizzes.filter((q) => !passedSet.has(q.id));
  }
}
