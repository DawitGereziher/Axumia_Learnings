/**
 * Building, ordering and publishing a course against a real PostgreSQL database
 * (docs/COURSE_FLOW.md).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CourseVersionsService } from '../learning/course-versions.service';
import { CacheService } from '../common/services/cache.service';
import { StorageService } from '../storage/storage.service';
import { CoursesService } from './courses.service';
import { LessonsService } from './lessons.service';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

/** The error code of a rejected call, or NONE. */
const outcome = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof BadRequestException) {
      return (e.getResponse() as { code?: string }).code ?? 'BAD_REQUEST';
    }
    if (e instanceof ForbiddenException) return 'FORBIDDEN';
    if (e instanceof NotFoundException) return 'NOT_FOUND';
    throw e;
  }
  return 'NONE';
};

suite('Course creation and publishing flow (database)', () => {
  let prisma: PrismaService;
  let courses: CoursesService;
  let lessons: LessonsService;
  const notify = jest.fn().mockResolvedValue(undefined);
  let owner: string;
  let admin: string;
  let learner: string;
  let stranger: string;
  let categoryId: string;
  const tag = randomUUID().slice(0, 8);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const cache = {
      delPattern: () => Promise.resolve(),
    } as unknown as CacheService;
    const versions = new CourseVersionsService(prisma);
    courses = new CoursesService(
      prisma,
      cache,
      {} as StorageService,
      versions,
      { add: jest.fn().mockResolvedValue(undefined) } as never,
      { notify } as never,
    );
    lessons = new LessonsService(
      prisma,
      {} as StorageService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      versions,
      {} as never,
    );
    const mkUser = async (role: string) =>
      (
        await prisma.user.create({
          data: {
            id: randomUUID(),
            email: `flow-${tag}-${role}-${randomUUID().slice(0, 6)}@example.test`,
            role,
          },
        })
      ).id;
    owner = await mkUser('instructor');
    admin = await mkUser('admin');
    learner = await mkUser('student');
    stranger = await mkUser('student');
    await prisma.instructorProfile.create({
      data: {
        user_id: owner,
        kyc_status: 'approved',
        is_active: true,
        hourly_rate: 500,
      },
    });
    categoryId = (
      await prisma.category.create({
        data: { name: `Flow ${tag}`, slug: `flow-${tag}` },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const positions = async (courseId: string) =>
    (
      await prisma.courseLesson.findMany({
        where: { course_id: courseId },
        orderBy: { position: 'asc' },
        select: { title: true, position: true },
      })
    ).map((l) => `${l.position}:${l.title}`);

  it('builds a course from a draft to a live course and keeps its order', async () => {
    // Start: an Amharic title still gets a working link; tags are tidied
    const course = await courses.create(owner, {
      title: 'የአማርኛ ሰዋሰው',
      language: 'am',
      level: 'beginner',
      tags: [' Grammar ', 'grammar', 'AMHARIC'],
    });
    expect(course.status).toBe('draft');
    expect(course.slug).toMatch(/^course-[a-z0-9]{6}$/);
    expect(course.tags).toEqual(['grammar', 'amharic']);
    expect(Number(course.price)).toBe(0);

    // Nothing to publish yet: the checklist and the publish route agree
    const ready = await courses.getReadiness(course.id, owner);
    expect(ready.canPublish).toBe(false);
    const missing = ready.items
      .filter((i) => i.required && !i.ok)
      .map((i) => i.key);
    expect(missing).toEqual(
      expect.arrayContaining(['description', 'category', 'lessons']),
    );
    expect(await outcome(courses.publishCourse(course.id, owner))).toBe(
      'COURSE_NOT_READY',
    );
    expect(await outcome(courses.getReadiness(course.id, stranger))).toBe(
      'FORBIDDEN',
    );

    // Two sections, lessons added out of order land at the end of their own section
    const s1 = await lessons.addSection(course.id, owner, { title: 'Letters' });
    const s2 = await lessons.addSection(course.id, owner, { title: 'Words' });
    expect([s1.position, s2.position]).toEqual([1, 2]);
    await lessons.addLesson(course.id, owner, {
      title: 'W1',
      section_id: s2.id,
      content_type: 'text' as never,
      description: 'Common words',
    });
    await lessons.addLesson(course.id, owner, {
      title: 'L1',
      section_id: s1.id,
      content_type: 'text' as never,
      description: 'The fidel',
    });
    await lessons.addLesson(course.id, owner, {
      title: 'L2',
      section_id: s1.id,
      content_type: 'text' as never,
      description: 'Vowel orders',
    });
    expect(await positions(course.id)).toEqual(['1:L1', '2:L2', '3:W1']);

    // Rename a section; move "Words" first and L2 into it
    await lessons.updateSection(s2.id, owner, { title: 'Everyday words' });
    const all = await prisma.courseLesson.findMany({
      where: { course_id: course.id },
      select: { id: true, title: true },
    });
    const id = (t: string) => all.find((l) => l.title === t)!.id;
    await lessons.reorderCurriculum(course.id, owner, {
      sections: [s2.id, s1.id],
      lessons: [
        { id: id('W1'), section_id: s2.id },
        { id: id('L2'), section_id: s2.id },
        { id: id('L1'), section_id: s1.id },
      ],
    });
    expect(await positions(course.id)).toEqual(['1:W1', '2:L2', '3:L1']);
    const outline = await lessons.getCourseSections(course.id, owner);
    expect(outline.map((s) => s.title)).toEqual(['Everyday words', 'Letters']);

    // A stale editor that leaves a lesson out changes nothing
    expect(
      await outcome(
        lessons.reorderCurriculum(course.id, owner, {
          sections: [s1.id, s2.id],
          lessons: [{ id: id('W1'), section_id: s1.id }],
        }),
      ),
    ).toBe('CURRICULUM_CHANGED');
    expect(await positions(course.id)).toEqual(['1:W1', '2:L2', '3:L1']);

    // The outline of a draft is hidden from others
    expect(await outcome(lessons.getCourseSections(course.id, stranger))).toBe(
      'NOT_FOUND',
    );
    expect(await outcome(lessons.getCourseSections(course.id))).toBe(
      'NOT_FOUND',
    );

    // Fill in the details and publish
    await courses.update(course.id, owner, {
      description: 'Learn to read and write Amharic.',
      category_id: categoryId,
    });
    const live = await courses.publishCourse(course.id, owner);
    expect((live as { status: string }).status).toBe('published');
    expect(await outcome(lessons.getCourseSections(course.id))).toBe('NONE');

    // A lesson added to the live course starts hidden; it shows only once it has content
    const empty = await lessons.addLesson(course.id, owner, {
      title: 'Draft lesson',
      section_id: s1.id,
      content_type: 'text' as never,
    });
    expect(empty.is_published).toBe(false);
    expect(
      await outcome(
        lessons.updateLesson(empty.id, owner, {
          is_published: true,
          title: 'Numbers',
        }),
      ),
    ).toBe('LESSON_CONTENT_MISSING');
    const stillHidden = await prisma.courseLesson.findUniqueOrThrow({
      where: { id: empty.id },
    });
    expect(stillHidden.is_published).toBe(false);
    expect(stillHidden.title).toBe('Numbers');

    // A video without captions stays hidden too
    const video = await prisma.courseLesson.create({
      data: {
        course_id: course.id,
        title: 'Video',
        content_type: 'youtube',
        youtube_video_id: 'encrypted-id',
        is_published: false,
        position: 99,
      },
    });
    expect(
      await outcome(
        lessons.updateLesson(video.id, owner, { is_published: true }),
      ),
    ).toBe('MEDIA_ALTERNATIVES_MISSING');

    await lessons.updateLesson(empty.id, owner, {
      description: '1 to 10',
      is_published: true,
    });
    expect(
      (await prisma.courseLesson.findUniqueOrThrow({ where: { id: empty.id } }))
        .is_published,
    ).toBe(true);

    // The last visible lesson of a live course can't go
    const visible = await prisma.courseLesson.findMany({
      where: { course_id: course.id, is_published: true },
      orderBy: { position: 'asc' },
    });
    for (const l of visible.slice(0, -1))
      await lessons.deleteLesson(l.id, owner);
    const last = visible[visible.length - 1];
    expect(await outcome(lessons.deleteLesson(last.id, owner))).toBe(
      'LAST_VISIBLE_LESSON',
    );
    expect(
      await outcome(
        lessons.updateLesson(last.id, owner, { is_published: false }),
      ),
    ).toBe('LAST_VISIBLE_LESSON');
  });

  it('unpublishes, archives and restores, and tells the instructor when an admin acts', async () => {
    const course = await courses.create(owner, {
      title: 'Status course',
      description: 'About statuses',
      category_id: categoryId,
    });
    await lessons.addLesson(course.id, owner, {
      title: 'Only',
      content_type: 'text' as never,
      description: 'Text',
    });
    await courses.publishCourse(course.id, owner);
    await prisma.coursePurchase.create({
      data: { user_id: learner, course_id: course.id, amount_paid: 0 },
    });

    // A reading lesson's text is its content: visitors see the title only
    const visitorView = await courses.findOne(course.slug, stranger);
    expect(visitorView.lessons[0].description).toBeNull();
    const buyerView = await courses.findOne(course.slug, learner);
    expect(buyerView.lessons[0].description).toBe('Text');

    expect(await outcome(courses.unpublishByOwner(course.id, stranger))).toBe(
      'FORBIDDEN',
    );
    expect((await courses.unpublishByOwner(course.id, owner)).status).toBe(
      'draft',
    );
    expect(await outcome(courses.unpublishByOwner(course.id, owner))).toBe(
      'BAD_REQUEST',
    );
    // A buyer still sees the outline of a course that left the catalogue
    expect(await outcome(lessons.getCourseSections(course.id, learner))).toBe(
      'NONE',
    );
    expect(await outcome(lessons.getCourseSections(course.id, stranger))).toBe(
      'NOT_FOUND',
    );

    expect(await outcome(courses.restoreCourse(course.id, owner))).toBe(
      'BAD_REQUEST',
    );
    await courses.archiveCourse(course.id, owner);
    expect((await courses.restoreCourse(course.id, owner)).status).toBe(
      'draft',
    );

    await courses.publishCourse(course.id, admin);
    notify.mockClear();
    await courses.notifyTakenDown(course.id, 'draft', 'Copyrighted video');
    expect(notify).toHaveBeenCalledWith(
      owner,
      expect.objectContaining({
        type: 'course_status_changed',
        body: expect.stringContaining('Reason: Copyrighted video'),
      }),
    );
  });

  it('checks thumbnails and keeps an unchanged one', async () => {
    expect(
      await outcome(
        courses.create(owner, {
          title: 'Pic',
          thumbnail: 'http://tracker.example/x.png',
        }),
      ),
    ).toBe('BAD_REQUEST');
    expect(
      await outcome(
        courses.create(owner, {
          title: 'Pic',
          thumbnail: `thumbnail/${stranger}/x.png`,
        }),
      ),
    ).toBe('BAD_REQUEST');
    const c = await courses.create(owner, {
      title: 'Pic',
      thumbnail: `thumbnail/${owner}/x.png`,
    });
    // An admin saving the course sends the instructor's thumbnail back unchanged
    expect(
      await outcome(
        courses.update(c.id, admin, {
          thumbnail: c.thumbnail!,
          title: 'Pic 2',
        }),
      ),
    ).toBe('NONE');
  });
});
