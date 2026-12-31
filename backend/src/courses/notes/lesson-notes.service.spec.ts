import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { LessonNotesService } from './lesson-notes.service';

function setup(
  opts: {
    purchase?: boolean;
    preview?: boolean;
    role?: string;
    owner?: string;
    missing?: boolean;
  } = {},
) {
  const prisma = {
    courseLesson: {
      findUnique: jest.fn().mockResolvedValue(
        opts.missing
          ? null
          : {
              course_id: 'c1',
              is_free_preview: !!opts.preview,
              is_published: true,
              course: {
                status: 'published',
                instructor: { user_id: opts.owner ?? 'teacher' },
              },
            },
      ),
    },
    coursePurchase: {
      findFirst: jest
        .fn()
        .mockResolvedValue(opts.purchase ? { id: 'p' } : null),
    },
    course: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ instructor: { user_id: 'teacher' } }),
    },
    user: {
      findUnique: jest.fn().mockResolvedValue({ role: opts.role ?? 'learner' }),
    },
    lessonNote: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest
        .fn()
        .mockImplementation(({ create }) =>
          Promise.resolve({ body: create.body, updated_at: new Date() }),
        ),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([
        {
          lesson_id: 'b',
          body: 'two',
          updated_at: new Date(),
          lesson: {
            title: 'B',
            position: 1,
            section: { title: 'S2', position: 2 },
          },
        },
        {
          lesson_id: 'a',
          body: 'one',
          updated_at: new Date(),
          lesson: {
            title: 'A',
            position: 3,
            section: { title: 'S1', position: 1 },
          },
        },
      ]),
    },
  };
  return { svc: new LessonNotesService(prisma as never), prisma };
}

describe('LessonNotesService (part 18)', () => {
  it('lets an enrolled learner save a note, stored with the course', async () => {
    const { svc, prisma } = setup({ purchase: true });
    await svc.save('l1', 'u1', 'Remember the formula');
    expect(prisma.lessonNote.upsert.mock.calls[0][0].create).toEqual({
      user_id: 'u1',
      lesson_id: 'l1',
      course_id: 'c1',
      body: 'Remember the formula',
    });
  });

  it('deletes the note when it is emptied', async () => {
    const { svc, prisma } = setup({ purchase: true });
    await expect(svc.save('l1', 'u1', '   ')).resolves.toEqual({
      body: '',
      updated_at: null,
    });
    expect(prisma.lessonNote.deleteMany).toHaveBeenCalledWith({
      where: { user_id: 'u1', lesson_id: 'l1' },
    });
    expect(prisma.lessonNote.upsert).not.toHaveBeenCalled();
  });

  it('refuses someone who is not enrolled', async () => {
    const { svc } = setup();
    await expect(svc.save('l1', 'u1', 'x')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(svc.get('l1', 'u1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('allows free previews, the instructor and admins', async () => {
    await expect(setup({ preview: true }).svc.get('l1', 'u1')).resolves.toEqual(
      { body: '', updated_at: null },
    );
    await expect(
      setup({ owner: 'u1' }).svc.get('l1', 'u1'),
    ).resolves.toBeDefined();
    await expect(
      setup({ role: 'admin' }).svc.get('l1', 'u1'),
    ).resolves.toBeDefined();
  });

  it('says when the lesson does not exist', async () => {
    await expect(
      setup({ missing: true }).svc.get('l1', 'u1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("lists notes in curriculum order, only the writer's own", async () => {
    const { svc, prisma } = setup();
    const list = await svc.listForCourse('c1', 'u1');
    expect(prisma.lessonNote.findMany.mock.calls[0][0].where).toEqual({
      user_id: 'u1',
      course_id: 'c1',
    });
    expect(list.map((n) => n.lesson_title)).toEqual(['A', 'B']);
  });
});
