import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** Longest note kept for one lesson, in characters. */
export const NOTE_MAX_LENGTH = 20_000;

/**
 * A learner's notes on lessons, kept on the server so they follow them between the web and the
 * phone (platform checklist part 18). Only the person who wrote a note can read it.
 */
@Injectable()
export class LessonNotesService {
  constructor(private readonly prisma: PrismaService) {}

  /** The lesson's course, if this person may take notes on it. */
  private async courseFor(lessonId: string, userId: string): Promise<string> {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: {
        course_id: true,
        is_free_preview: true,
        is_published: true,
        course: {
          select: {
            status: true,
            instructor: { select: { user_id: true } },
          },
        },
      },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    if (await this.mayUseCourse(lesson.course_id, userId, lesson)) {
      return lesson.course_id;
    }
    throw new ForbiddenException('Enrol in this course to keep notes on it');
  }

  private async mayUseCourse(
    courseId: string,
    userId: string,
    lesson?: {
      is_free_preview: boolean | null;
      is_published: boolean | null;
      course: {
        status: string | null;
        instructor: { user_id: string } | null;
      } | null;
    },
  ): Promise<boolean> {
    if (
      lesson?.is_free_preview &&
      lesson.is_published &&
      lesson.course?.status === 'published'
    ) {
      return true;
    }
    const [purchase, course, user] = await Promise.all([
      this.prisma.coursePurchase.findFirst({
        where: {
          user_id: userId,
          course_id: courseId,
          access_revoked_at: null,
        },
        select: { id: true },
      }),
      lesson
        ? Promise.resolve(null)
        : this.prisma.course.findUnique({
            where: { id: courseId },
            select: { instructor: { select: { user_id: true } } },
          }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      }),
    ]);
    const instructorUser =
      lesson?.course?.instructor?.user_id ?? course?.instructor?.user_id;
    return !!purchase || instructorUser === userId || user?.role === 'admin';
  }

  async get(lessonId: string, userId: string) {
    await this.courseFor(lessonId, userId);
    const note = await this.prisma.lessonNote.findUnique({
      where: { user_id_lesson_id: { user_id: userId, lesson_id: lessonId } },
      select: { body: true, updated_at: true },
    });
    return { body: note?.body ?? '', updated_at: note?.updated_at ?? null };
  }

  /** Saves the note; an empty note deletes it. */
  async save(lessonId: string, userId: string, body: string) {
    const courseId = await this.courseFor(lessonId, userId);
    const where = {
      user_id_lesson_id: { user_id: userId, lesson_id: lessonId },
    };
    if (!body.trim()) {
      await this.prisma.lessonNote.deleteMany({
        where: { user_id: userId, lesson_id: lessonId },
      });
      return { body: '', updated_at: null };
    }
    const note = await this.prisma.lessonNote.upsert({
      where,
      create: {
        user_id: userId,
        lesson_id: lessonId,
        course_id: courseId,
        body,
      },
      update: { body },
      select: { body: true, updated_at: true },
    });
    return note;
  }

  /** Every note this person has in a course, in curriculum order, for the notes list and export. */
  async listForCourse(courseId: string, userId: string) {
    const notes = await this.prisma.lessonNote.findMany({
      where: { user_id: userId, course_id: courseId },
      select: {
        lesson_id: true,
        body: true,
        updated_at: true,
        lesson: {
          select: {
            title: true,
            position: true,
            section: { select: { title: true, position: true } },
          },
        },
      },
    });
    // Notes stay readable to their writer even after access to the course ends
    return notes
      .sort(
        (a, b) =>
          (a.lesson.section?.position ?? 0) -
            (b.lesson.section?.position ?? 0) ||
          (a.lesson.position ?? 0) - (b.lesson.position ?? 0),
      )
      .map((n) => ({
        lesson_id: n.lesson_id,
        lesson_title: n.lesson.title,
        section_title: n.lesson.section?.title ?? null,
        body: n.body,
        updated_at: n.updated_at,
      }));
  }
}
