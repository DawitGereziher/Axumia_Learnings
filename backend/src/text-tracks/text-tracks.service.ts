import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { canonicalLanguageTag, isLanguageTag } from '../common/i18n/locales';
import {
  TRACK_KINDS,
  TRACK_LIMITS,
  TrackError,
  TrackKind,
  cleanTranscript,
  parseCaptionFile,
  parseWebVtt,
  toPlainCues,
  toWebVtt,
} from './text-track';

export interface TrackInput {
  kind: string;
  language: string;
  label?: string;
  is_default?: boolean | string;
  /** Pasted transcript text, when no file is sent */
  text?: string;
}

const SUMMARY = {
  id: true,
  lesson_id: true,
  kind: true,
  language: true,
  label: true,
  is_default: true,
  cue_count: true,
  updated_at: true,
} as const;

/** Decodes an upload as UTF-8 (or UTF-16 with a byte order mark), refusing anything else. */
export function decodeText(buffer: Buffer): string {
  try {
    if (buffer[0] === 0xff && buffer[1] === 0xfe) {
      return new TextDecoder('utf-16le', { fatal: true }).decode(buffer);
    }
    if (buffer[0] === 0xfe && buffer[1] === 0xff) {
      return new TextDecoder('utf-16be', { fatal: true }).decode(buffer);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new TrackError(
      'NOT_UTF8',
      'Save the file as UTF-8 text and upload it again',
    );
  }
}

/**
 * Captions, subtitles, audio descriptions and transcripts for lessons (phase 6, X-02).
 * Instructors of the course manage them; anyone who may open the lesson may read them.
 */
@Injectable()
export class TextTracksService {
  constructor(private readonly prisma: PrismaService) {}

  private async loadLesson(lessonId: string) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: {
        id: true,
        course_id: true,
        is_free_preview: true,
        course: { select: { instructor: { select: { user_id: true } } } },
      },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    return lesson;
  }

  private async isAdmin(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    return user?.role === 'admin';
  }

  private async assertManage(lessonId: string, userId: string) {
    const lesson = await this.loadLesson(lessonId);
    if (
      lesson.course.instructor.user_id !== userId &&
      !(await this.isAdmin(userId))
    ) {
      throw new ForbiddenException('You do not own this lesson');
    }
    return lesson;
  }

  /** Same rule as the lesson itself: free preview, an active purchase, the instructor or an admin. */
  private async assertRead(lessonId: string, userId: string | null) {
    const lesson = await this.loadLesson(lessonId);
    if (lesson.is_free_preview) return lesson;
    if (!userId) throw new ForbiddenException('Sign in to open this lesson');
    if (lesson.course.instructor.user_id === userId) return lesson;
    const purchase = await this.prisma.coursePurchase.findFirst({
      where: {
        user_id: userId,
        course_id: lesson.course_id,
        access_revoked_at: null,
      },
      select: { id: true },
    });
    if (purchase || (await this.isAdmin(userId))) return lesson;
    throw new ForbiddenException('Enrol in this course to open the lesson');
  }

  async list(lessonId: string, userId: string | null) {
    await this.assertRead(lessonId, userId);
    return this.prisma.lessonTextTrack.findMany({
      where: { lesson_id: lessonId },
      select: SUMMARY,
      orderBy: [{ kind: 'asc' }, { is_default: 'desc' }, { language: 'asc' }],
    });
  }

  private async find(lessonId: string, trackId: string) {
    const track = await this.prisma.lessonTextTrack.findFirst({
      where: { id: trackId, lesson_id: lessonId },
    });
    if (!track) throw new NotFoundException('Track not found');
    return track;
  }

  /** One track with its cues (or transcript text) as JSON, for players that draw captions. */
  async get(lessonId: string, trackId: string, userId: string | null) {
    await this.assertRead(lessonId, userId);
    const track = await this.find(lessonId, trackId);
    const {
      body,
      created_by: _createdBy,
      created_at: _createdAt,
      ...rest
    } = track;
    if (track.kind === 'transcript') return { ...rest, text: body };
    return { ...rest, cues: toPlainCues(parseWebVtt(body)) };
  }

  /** The stored WebVTT, for a <track> element. */
  async vtt(lessonId: string, trackId: string, userId: string | null) {
    await this.assertRead(lessonId, userId);
    const track = await this.find(lessonId, trackId);
    if (track.kind === 'transcript') {
      throw new NotFoundException('A transcript has no WebVTT form');
    }
    return track.body;
  }

  async save(
    lessonId: string,
    userId: string,
    input: TrackInput,
    file?: Buffer,
  ) {
    await this.assertManage(lessonId, userId);

    const kind = input.kind as TrackKind;
    if (!(TRACK_KINDS as readonly string[]).includes(kind)) {
      throw new BadRequestException({
        code: 'BAD_KIND',
        message: `kind must be one of ${TRACK_KINDS.join(', ')}`,
      });
    }
    if (!isLanguageTag(input.language)) {
      throw new BadRequestException({
        code: 'BAD_LANGUAGE',
        message: 'language must be a language tag such as en, am or pt-BR',
      });
    }
    const language = canonicalLanguageTag(input.language);
    const label = (input.label ?? '').trim().slice(0, 100) || language;
    const isDefault = input.is_default === true || input.is_default === 'true';

    let body: string;
    let cueCount = 0;
    try {
      if (file && file.length > TRACK_LIMITS.maxBytes) {
        throw new TrackError('TOO_LARGE', 'The file is larger than 2 MB');
      }
      if (kind === 'transcript') {
        const raw = file ? decodeText(file) : (input.text ?? '');
        body = cleanTranscript(raw);
      } else {
        if (!file) {
          throw new TrackError(
            'NO_FILE',
            'Attach a WebVTT (.vtt) or SubRip (.srt) file as "file"',
          );
        }
        const cues = parseCaptionFile(decodeText(file));
        body = toWebVtt(cues);
        cueCount = cues.length;
      }
    } catch (e) {
      if (e instanceof TrackError) {
        throw new BadRequestException({ code: e.code, message: e.message });
      }
      throw e;
    }

    return this.prisma.$transaction(async (tx) => {
      if (isDefault) {
        await tx.lessonTextTrack.updateMany({
          where: { lesson_id: lessonId, kind, NOT: { language } },
          data: { is_default: false },
        });
      }
      return tx.lessonTextTrack.upsert({
        where: {
          lesson_id_kind_language: { lesson_id: lessonId, kind, language },
        },
        create: {
          lesson_id: lessonId,
          kind,
          language,
          label,
          is_default: isDefault,
          body,
          cue_count: cueCount,
          created_by: userId,
        },
        update: { label, is_default: isDefault, body, cue_count: cueCount },
        select: SUMMARY,
      });
    });
  }

  async remove(lessonId: string, trackId: string, userId: string) {
    await this.assertManage(lessonId, userId);
    await this.find(lessonId, trackId);
    await this.prisma.lessonTextTrack.delete({ where: { id: trackId } });
    return { deleted: true };
  }
}
