import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { TranscodingService } from '../transcoding/transcoding.service';
import { isOwnUploadKey } from '../storage/upload-policy';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { ContentService, ContentType } from '../content/content.service';
import { ContentSecurityService } from '../content/content-security.service';
import { RateLimitService } from '../common/services/rate-limit.service';
import { AccessLogService } from '../common/services/access-log.service';
import { AddLessonDto } from './dto/add-lesson.dto';
import { UpdateLessonDto } from './dto/update-lesson.dto';
import { AddSectionDto } from './dto/add-section.dto';
import { AddMaterialDto } from './dto/add-material.dto';
import { CourseVersionsService } from '../learning/course-versions.service';
import { LearningGateService } from '../learning/learning-gate.service';

@Injectable()
export class LessonsService {
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private contentService: ContentService,
    private contentSecurity: ContentSecurityService,
    private rateLimit: RateLimitService,
    private accessLog: AccessLogService,
    private versions: CourseVersionsService,
    private gate: LearningGateService,
    @Optional() private transcoding?: TranscodingService,
  ) {}

  /**
   * A published course whose curriculum changed gets a new version, so learners who enrol
   * from now on are pinned to what they actually see (phase 4, L-06).
   */
  private async onCurriculumChanged(courseId: string, userId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { status: true },
    });
    if (course?.status === 'published') {
      await this.versions.recordPublished(courseId, userId);
    }
  }

  /** The course's instructor or an admin may change its curriculum. */
  private async assertCanEditCourse(
    course: { instructor: { user_id: string } | null } | null,
    userId: string,
    message = 'Not authorised',
  ) {
    if (!course) throw new NotFoundException('Course not found');
    if (course.instructor?.user_id === userId) return;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (user?.role !== 'admin') throw new ForbiddenException(message);
  }

  /** A section a lesson is put in must belong to the same course. */
  private async assertSectionInCourse(
    sectionId: string | null | undefined,
    courseId: string,
  ) {
    if (!sectionId) return;
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: { course_id: true },
    });
    if (!section || section.course_id !== courseId) {
      throw new BadRequestException('That section is not part of this course');
    }
  }

  /**
   * Turns the content fields of an add or edit request into lesson columns, so a new
   * YouTube link is checked and encrypted the same way on both paths.
   */
  private contentColumns(
    dto: Partial<AddLessonDto>,
    userId: string,
  ): Record<string, unknown> {
    const data: Record<string, unknown> = {};
    if (dto.content_type) data.content_type = dto.content_type;
    if (dto.storage_type) data.storage_type = dto.storage_type;

    if (dto.youtube_url) {
      if (!this.contentService.isValidYouTubeUrl(dto.youtube_url)) {
        throw new BadRequestException('That is not a YouTube video link');
      }
      const processed = this.contentService.processYouTubeUrl(dto.youtube_url);
      data.content_type = ContentType.YOUTUBE;
      data.storage_type = 'youtube';
      data.external_url = dto.youtube_url;
      data.youtube_video_id = processed?.encryptedId ?? null;
      data.video_key = null;
      data.hls_key = null;
      data.poster_key = null;
      data.transcode_status = null;
      data.embed_code = null;
    }

    if (dto.video_key) {
      if (!isOwnUploadKey(dto.video_key, userId, ['video'])) {
        throw new ForbiddenException('Upload the video yourself first');
      }
      data.video_key = dto.video_key;
      // A new file: drop the old HLS until the new one is transcoded (part 17)
      data.hls_key = null;
      data.poster_key = null;
      data.transcoded_from = null;
      data.transcode_status = null;
      data.transcode_error = null;
      data.content_type = ContentType.VIDEO;
      data.storage_type = 's3';
      data.youtube_video_id = null;
      data.embed_code = null;
    }

    if (dto.external_url && !dto.youtube_url) {
      if (
        !/^https?:\/\//i.test(dto.external_url) &&
        !isOwnUploadKey(dto.external_url, userId, ['pdf', 'material'])
      ) {
        throw new ForbiddenException('Upload the file yourself first');
      }
      data.external_url = dto.external_url;
      if (dto.content_type === ContentType.PDF) {
        data.storage_type = /^https?:\/\//i.test(dto.external_url)
          ? 'external'
          : 's3';
      } else if (!data.storage_type) {
        data.storage_type = 'external';
      }
    }

    if (dto.embed_code) {
      data.embed_code = dto.embed_code;
      data.content_type = ContentType.EMBEDDED;
      data.storage_type = 'embedded';
    }
    return data;
  }

  // ── Lesson CRUD ─────────────────────────────────────────────────────────────

  async addLesson(
    courseId: string,
    instructorUserId: string,
    dto: AddLessonDto,
  ) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: { instructor: true },
    });
    await this.assertCanEditCourse(course, instructorUserId);
    await this.assertSectionInCourse(dto.section_id, courseId);

    const lessonData: any = {
      course_id: courseId,
      title: dto.title,
      description: dto.description,
      position: dto.position ?? 1,
      is_free_preview: dto.is_free_preview ?? false,
      content_type: ContentType.YOUTUBE,
      storage_type: 'youtube',
      section_id: dto.section_id ?? undefined,
      duration_s: dto.duration_s ?? null,
      requires_progress: dto.requires_progress ?? true,
      is_published: true,
      ...this.contentColumns(dto, instructorUserId),
    };

    const lesson = await this.prisma.courseLesson.create({ data: lessonData });
    if (lesson.video_key)
      await this.transcoding?.enqueue(lesson.id, lesson.video_key);

    await this.prisma.course.update({
      where: { id: courseId },
      data: { total_lessons: { increment: 1 } },
    });
    await this.onCurriculumChanged(courseId, instructorUserId);

    return lesson;
  }

  async updateLesson(
    lessonId: string,
    instructorUserId: string,
    dto: UpdateLessonDto,
  ) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      include: { course: { include: { instructor: true } } },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    await this.assertCanEditCourse(
      lesson.course,
      instructorUserId,
      'Not authorized to edit this lesson',
    );
    if (dto.section_id !== undefined) {
      await this.assertSectionInCourse(dto.section_id, lesson.course_id);
    }

    // Only real columns are written; content fields go through the same checks as a new lesson.
    const data: Record<string, unknown> = {};
    for (const key of [
      'title',
      'description',
      'position',
      'is_free_preview',
      'is_published',
      'duration_s',
      'requires_progress',
      'section_id',
    ] as const) {
      if (dto[key] !== undefined) data[key] = dto[key];
    }
    // A field sent back unchanged (the edit form sends the whole lesson) is not re-checked,
    // so an admin can edit a lesson whose files the instructor uploaded.
    const changed: Partial<AddLessonDto> = { ...dto };
    if (changed.youtube_url && changed.youtube_url === lesson.external_url)
      delete changed.youtube_url;
    if (changed.external_url && changed.external_url === lesson.external_url)
      delete changed.external_url;
    if (changed.video_key && changed.video_key === lesson.video_key)
      delete changed.video_key;
    if (changed.embed_code && changed.embed_code === lesson.embed_code)
      delete changed.embed_code;
    Object.assign(data, this.contentColumns(changed, instructorUserId));

    const updated = await this.prisma.courseLesson.update({
      where: { id: lessonId },
      data,
    });
    if (changed.video_key && updated.video_key) {
      await this.transcoding?.enqueue(updated.id, updated.video_key);
    }
    await this.onCurriculumChanged(lesson.course_id, instructorUserId);
    return updated;
  }

  async deleteLesson(lessonId: string, instructorUserId: string) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      include: { course: { include: { instructor: true } } },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    await this.assertCanEditCourse(
      lesson.course,
      instructorUserId,
      'Not authorized to delete this lesson',
    );
    const deleted = await this.prisma.courseLesson.delete({
      where: { id: lessonId },
    });
    // Streaming copies are only ever played through this lesson (part 17)
    if (lesson.hls_key && this.storage.privateStorageReady()) {
      await this.storage
        .deletePrefix('private', `hls/${lessonId}/`)
        .catch(() => undefined);
    }
    await this.prisma.course.updateMany({
      where: { id: lesson.course_id, total_lessons: { gt: 0 } },
      data: { total_lessons: { decrement: 1 } },
    });
    await this.onCurriculumChanged(lesson.course_id, instructorUserId);
    return deleted;
  }

  // ── Sections ────────────────────────────────────────────────────────────────

  async addSection(
    courseId: string,
    instructorUserId: string,
    dto: AddSectionDto,
  ) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: { instructor: true },
    });
    await this.assertCanEditCourse(course, instructorUserId);
    const section = await this.prisma.courseSection.create({
      data: {
        course_id: courseId,
        title: dto.title,
        description: dto.description,
        position: dto.position ?? 1,
      },
    });
    await this.onCurriculumChanged(courseId, instructorUserId);
    return section;
  }

  async deleteSection(sectionId: string, instructorUserId: string) {
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      include: { course: { include: { instructor: true } } },
    });
    if (!section) throw new NotFoundException('Section not found');

    const user = await this.prisma.user.findUnique({
      where: { id: instructorUserId },
      select: { role: true },
    });
    const isOwner = section.course.instructor.user_id === instructorUserId;
    const isAdmin = user?.role === 'admin';
    if (!isOwner && !isAdmin) throw new ForbiddenException('Not authorised');

    // Move all lessons in this section to course root before deleting
    await this.prisma.courseLesson.updateMany({
      where: { section_id: sectionId },
      data: { section_id: null },
    });
    await this.prisma.courseSection.delete({ where: { id: sectionId } });
    await this.onCurriculumChanged(section.course_id, instructorUserId);
  }

  async getCourseSections(courseId: string) {
    return this.prisma.courseSection.findMany({
      where: { course_id: courseId },
      orderBy: { position: 'asc' },
      // Outline only: the lesson's links, keys and embed code are for buyers and come
      // from the video-url route, which checks the purchase.
      include: {
        lessons: {
          where: { is_published: true },
          orderBy: { position: 'asc' },
          select: {
            id: true,
            title: true,
            position: true,
            section_id: true,
            content_type: true,
            duration_s: true,
            is_free_preview: true,
          },
        },
      },
    });
  }

  // ── Materials ────────────────────────────────────────────────────────────────

  async addMaterial(
    lessonId: string,
    instructorUserId: string,
    dto: AddMaterialDto,
  ) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      include: { course: { include: { instructor: true } } },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');

    const user = await this.prisma.user.findUnique({
      where: { id: instructorUserId },
      select: { role: true },
    });
    const isOwner = lesson.course.instructor?.user_id === instructorUserId;
    const isAdmin = user?.role === 'admin';
    if (!isOwner && !isAdmin) {
      throw new ForbiddenException(
        'Not authorised to add materials to this lesson',
      );
    }

    if (
      dto.file_url &&
      !isOwnUploadKey(dto.file_url, instructorUserId, ['material', 'pdf'])
    ) {
      throw new ForbiddenException('Upload the file yourself first');
    }

    const material = await this.prisma.lessonMaterial.create({
      data: {
        lesson_id: lessonId,
        title: dto.title,
        description: dto.description,
        material_type: dto.material_type,
        file_url: dto.file_url,
        file_name: dto.file_name,
        file_size: dto.file_size,
        is_downloadable: dto.is_downloadable !== false,
        is_free_preview: dto.is_free_preview ?? false,
        position: 1,
      },
    });
    await this.prisma.course.update({
      where: { id: lesson.course_id },
      data: { total_materials: { increment: 1 } },
    });
    return material;
  }

  async deleteMaterial(materialId: string, instructorUserId: string) {
    const material = await this.prisma.lessonMaterial.findUnique({
      where: { id: materialId },
      include: {
        lesson: { include: { course: { include: { instructor: true } } } },
      },
    });
    if (!material) throw new NotFoundException('Material not found');

    const user = await this.prisma.user.findUnique({
      where: { id: instructorUserId },
      select: { role: true },
    });
    const isOwner =
      material.lesson.course.instructor?.user_id === instructorUserId;
    const isAdmin = user?.role === 'admin';
    if (!isOwner && !isAdmin) {
      throw new ForbiddenException('Not authorised to delete this material');
    }

    await this.prisma.lessonMaterial.delete({ where: { id: materialId } });
    await this.prisma.course.update({
      where: { id: material.lesson.course_id },
      data: { total_materials: { decrement: 1 } },
    });
    return { message: 'Material deleted successfully' };
  }

  async getMaterialDownloadUrl(
    materialId: string,
    userId: string,
  ): Promise<{ url: string; fileName: string }> {
    const material = await this.prisma.lessonMaterial.findUnique({
      where: { id: materialId },
      include: {
        lesson: { include: { course: { include: { instructor: true } } } },
      },
    });
    if (!material) throw new NotFoundException('Material not found');

    const lesson = material.lesson;
    const isFree = material.is_free_preview || lesson.is_free_preview;

    if (!isFree) {
      const isInstructor = lesson.course.instructor.user_id === userId;
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      });
      const isAdmin = user?.role === 'admin';

      if (!isInstructor && !isAdmin) {
        const purchase = await this.prisma.coursePurchase.findUnique({
          where: {
            access_revoked_at: null,
            user_id_course_id: { user_id: userId, course_id: lesson.course_id },
          },
        });
        if (!purchase)
          throw new ForbiddenException(
            'Purchase this course to download materials',
          );
        await this.gate.assertUnlocked(userId, lesson);
      }
    }

    if (!material.file_url)
      throw new NotFoundException('No file key found for material');

    if (
      material.file_url.startsWith('http://') ||
      material.file_url.startsWith('https://')
    ) {
      return {
        url: material.file_url,
        fileName: material.file_name || material.title,
      };
    }

    const signedUrl = await this.storage.getSignedUrl(material.file_url);
    return { url: signedUrl, fileName: material.file_name || material.title };
  }

  // ── Content Access (Video URL signing) ──────────────────────────────────────

  async getLessonVideoUrl(
    lessonId: string,
    userId: string,
    requestIp?: string,
    userAgent?: string,
    referrer?: string,
  ): Promise<{ url: string; content_type: string }> {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      include: { course: true },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');

    await this.rateLimit.checkRateLimit({
      userId,
      ip: requestIp,
      resourceType: 'video',
    });

    try {
      const isPublicPreview =
        lesson.is_free_preview &&
        lesson.is_published &&
        lesson.course?.status === 'published';
      if (!isPublicPreview) {
        const isInstructor =
          lesson.course?.instructor_id &&
          (
            await this.prisma.instructorProfile.findUnique({
              where: { id: lesson.course.instructor_id },
              select: { user_id: true },
            })
          )?.user_id === userId;
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          select: { role: true },
        });
        const isAdmin = user?.role === 'admin';

        if (!isInstructor && !isAdmin) {
          const purchase = await this.prisma.coursePurchase.findUnique({
            where: {
              access_revoked_at: null,
              user_id_course_id: {
                user_id: userId,
                course_id: lesson.course_id,
              },
            },
          });
          if (!purchase) {
            throw new ForbiddenException('Purchase this course to watch');
          }
          await this.gate.assertUnlocked(userId, lesson);
        }
      }

      // A transcoded video plays as HLS in the quality the connection allows (part 17)
      const hlsReady =
        lesson.content_type === 'video' &&
        !!lesson.hls_key &&
        lesson.transcode_status === 'ready' &&
        lesson.transcoded_from === lesson.video_key &&
        !!this.transcoding;
      const contentUrl = hlsReady
        ? `/content/hls/${lesson.id}/${this.transcoding!.playbackToken(lesson.id, userId)}/master.m3u8`
        : await this.contentService.generateContentUrl(lesson, userId);
      const poster =
        hlsReady && lesson.poster_key
          ? await this.storage.getSignedUrl(lesson.poster_key).catch(() => null)
          : null;

      // Uploaded files come back as short-lived signed storage links. YouTube and other
      // third-party links are returned as they are: a token appended to them was never
      // checked by anyone and only told the third party who was watching.
      const signedUrl = contentUrl;

      await this.accessLog.logAccess({
        userId,
        lessonId,
        courseId: lesson.course_id,
        accessType: 'video',
        ipAddress: requestIp,
        userAgent,
        referrer,
        success: true,
      });

      return {
        url: signedUrl,
        content_type: lesson.content_type ?? 'youtube',
        // hls: url is a path on this API to an HLS playlist; file: a signed link to the upload
        ...(lesson.content_type === 'video'
          ? {
              format: hlsReady ? 'hls' : 'file',
              poster,
              transcode_status: lesson.transcode_status ?? null,
            }
          : {}),
      };
    } catch (error) {
      await this.accessLog.logAccess({
        userId,
        lessonId,
        courseId: lesson.course_id,
        accessType: 'video',
        ipAddress: requestIp,
        userAgent,
        referrer,
        success: false,
      });
      throw error;
    }
  }
}
