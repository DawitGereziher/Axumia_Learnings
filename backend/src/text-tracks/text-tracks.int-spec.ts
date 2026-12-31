/**
 * Captions, transcripts and the publish rule against a real PostgreSQL database (phase 6, X-02).
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { randomUUID } from 'crypto';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CourseVersionsService } from '../learning/course-versions.service';
import { CoursesService } from '../courses/courses.service';
import { CacheService } from '../common/services/cache.service';
import { StorageService } from '../storage/storage.service';
import { TextTracksService } from './text-tracks.service';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const VTT = Buffer.from(
  'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello <b>class</b>\n\n00:00:04.000 --> 00:00:05.000\nBye',
);
const SRT = Buffer.from('1\r\n00:00:01,000 --> 00:00:02,000\r\nሰላም\r\n');

const errorCode = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof BadRequestException) {
      return (e.getResponse() as { code?: string }).code ?? 'BAD_REQUEST';
    }
    if (e instanceof ForbiddenException) return 'FORBIDDEN';
    throw e;
  }
  return 'NONE';
};

suite('Captions and transcripts (database)', () => {
  let prisma: PrismaService;
  let tracks: TextTracksService;
  let courses: CoursesService;
  let owner: string;
  let learner: string;
  let stranger: string;
  let courseId: string;
  let video: string;
  let audio: string;
  let preview: string;
  const tag = randomUUID().slice(0, 8);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    tracks = new TextTracksService(prisma);
    const cache = {
      delPattern: () => Promise.resolve(),
    } as unknown as CacheService;
    courses = new CoursesService(
      prisma,
      cache,
      {} as StorageService,
      new CourseVersionsService(prisma),
      { add: jest.fn().mockResolvedValue(undefined) } as never,
    );
    const mkUser = async (role: string) =>
      (
        await prisma.user.create({
          data: {
            id: randomUUID(),
            email: `tracks-${tag}-${role}-${randomUUID().slice(0, 6)}@example.test`,
            role,
          },
        })
      ).id;
    owner = await mkUser('instructor');
    learner = await mkUser('student');
    stranger = await mkUser('student');
    const profile = await prisma.instructorProfile.create({
      data: {
        user_id: owner,
        kyc_status: 'approved',
        is_active: true,
        hourly_rate: 500,
      },
    });
    // A course that meets every other publish rule, so only captions are tested here
    const category = await prisma.category.create({
      data: { name: `Tracks ${tag}`, slug: `tracks-${tag}` },
    });
    const course = await prisma.course.create({
      data: {
        instructor_id: profile.id,
        category_id: category.id,
        title: `Tracks ${tag}`,
        description: 'A course with media',
        slug: `tracks-${tag}`,
        price: 0,
        status: 'draft',
      },
    });
    courseId = course.id;
    const mkLesson = async (
      title: string,
      content_type: string,
      position: number,
      is_free_preview = false,
    ) =>
      (
        await prisma.courseLesson.create({
          data: {
            course_id: courseId,
            title,
            position,
            content_type,
            is_free_preview,
            ...(content_type === 'youtube'
              ? { youtube_video_id: 'encrypted-id' }
              : content_type === 'video'
                ? { video_key: `video/${owner}/v.mp4` }
                : { external_url: `https://media.example/${title}.mp3` }),
          },
        })
      ).id;
    video = await mkLesson('Video', 'youtube', 1);
    audio = await mkLesson('Audio', 'audio', 2);
    preview = await mkLesson('Preview', 'video', 3, true);
    await prisma.coursePurchase.create({
      data: { user_id: learner, course_id: courseId, amount_paid: 0 },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('refuses to publish while media lessons lack captions or a transcript', async () => {
    let lessons: { lesson_id: string; needs: string }[] = [];
    try {
      await courses.publishCourse(courseId, owner);
    } catch (e) {
      const body = (e as BadRequestException).getResponse() as {
        code: string;
        lessons: { lesson_id: string; needs: string }[];
      };
      expect(body.code).toBe('MEDIA_ALTERNATIVES_MISSING');
      lessons = body.lessons;
    }
    expect(lessons.map((l) => [l.lesson_id, l.needs]).sort()).toEqual(
      [
        [video, 'captions'],
        [audio, 'transcript'],
        [preview, 'captions'],
      ].sort(),
    );
  });

  it('lets only the instructor add tracks, and checks them', async () => {
    expect(
      await errorCode(
        tracks.save(video, stranger, { kind: 'captions', language: 'en' }, VTT),
      ),
    ).toBe('FORBIDDEN');
    expect(
      await errorCode(
        tracks.save(
          video,
          owner,
          { kind: 'captions', language: 'english' },
          VTT,
        ),
      ),
    ).toBe('BAD_LANGUAGE');
    expect(
      await errorCode(
        tracks.save(video, owner, { kind: 'captions', language: 'en' }),
      ),
    ).toBe('NO_FILE');
    expect(
      await errorCode(
        tracks.save(
          video,
          owner,
          { kind: 'captions', language: 'en' },
          Buffer.from('not captions'),
        ),
      ),
    ).toBe('BAD_TIMING');
  });

  it('stores captions as WebVTT, replaces by language and keeps one default', async () => {
    const en = await tracks.save(
      video,
      owner,
      {
        kind: 'captions',
        language: 'en',
        label: 'English',
        is_default: 'true',
      },
      VTT,
    );
    expect(en.cue_count).toBe(2);
    const am = await tracks.save(
      video,
      owner,
      { kind: 'captions', language: 'AM', label: 'አማርኛ', is_default: true },
      SRT,
    );
    expect(am.language).toBe('am');
    const again = await tracks.save(
      video,
      owner,
      { kind: 'captions', language: 'en', label: 'English (edited)' },
      VTT,
    );
    expect(again.id).toBe(en.id);

    const list = await tracks.list(video, learner);
    expect(list.map((t) => [t.language, t.is_default])).toEqual([
      ['am', true],
      ['en', false],
    ]);
    const vtt = await tracks.vtt(video, am.id, learner);
    expect(vtt).toBe('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nሰላም\n');
    const json = await tracks.get(video, en.id, learner);
    expect(json).toMatchObject({
      label: 'English (edited)',
      cues: [
        { start: 1, end: 3, text: 'Hello class' },
        { start: 4, end: 5, text: 'Bye' },
      ],
    });
  });

  it('keeps tracks from people who cannot open the lesson', async () => {
    expect(await errorCode(tracks.list(video, stranger))).toBe('FORBIDDEN');
    expect(await errorCode(tracks.list(video, null))).toBe('FORBIDDEN');
    await tracks.save(
      preview,
      owner,
      { kind: 'captions', language: 'en' },
      VTT,
    );
    expect(await tracks.list(preview, null)).toHaveLength(1);
  });

  it('takes a pasted transcript and then publishes', async () => {
    const t = await tracks.save(audio, owner, {
      kind: 'transcript',
      language: 'en',
      text: 'Welcome.\r\n\r\n\r\nToday we start.',
    });
    expect(await tracks.get(audio, t.id, learner)).toMatchObject({
      text: 'Welcome.\n\nToday we start.',
    });
    const published = await courses.publishCourse(courseId, owner);
    expect((published as { status: string }).status).toBe('published');
  });

  it('removes a track', async () => {
    const [first] = await tracks.list(video, owner);
    expect(await tracks.remove(video, first.id, owner)).toEqual({
      deleted: true,
    });
    expect(await tracks.list(video, owner)).toHaveLength(1);
  });
});
