import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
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
    const user = await this.prisma.user.findUnique({
      where: { id: instructorUserId },
      select: { role: true },
    });
    if (
      !course ||
      (course.instructor.user_id !== instructorUserId && user?.role !== 'admin')
    ) {
      throw new ForbiddenException('Not authorised');
    }

    const sectionId = dto.section_id ?? undefined;

    const lessonData: any = {
      course_id: courseId,
      title: dto.title,
      description: dto.description,
      position: dto.position ?? 1,
      is_free_preview: dto.is_free_preview ?? false,
      content_type: dto.content_type ?? ContentType.YOUTUBE,
      storage_type: dto.storage_type ?? 'youtube',
      section_id: sectionId,
      duration_s: dto.duration_s ?? null,
      requires_progress: dto.requires_progress ?? true,
      is_published: true,
    };

    // Handle YouTube content
    if (dto.youtube_url) {
      lessonData.content_type = ContentType.YOUTUBE;
      lessonData.storage_type = 'youtube';
      lessonData.external_url = dto.youtube_url;
      if (this.contentService.isValidYouTubeUrl(dto.youtube_url)) {
        const processed = this.contentService.processYouTubeUrl(
          dto.youtube_url,
        );
        if (processed) {
          lessonData.youtube_video_id = processed.encryptedId;
        }
      }
    }

    if (dto.video_key) {
      lessonData.video_key = dto.video_key;
      lessonData.content_type = ContentType.VIDEO;
      lessonData.storage_type = 's3';
    }

    if (dto.external_url) {
      lessonData.external_url = dto.external_url;
      if (dto.content_type === ContentType.PDF) {
        lessonData.content_type = ContentType.PDF;
        lessonData.storage_type = 's3';
      } else if (dto.content_type === ContentType.TEXT) {
        lessonData.content_type = ContentType.TEXT;
        lessonData.storage_type = 'external';
      } else if (!lessonData.storage_type) {
        lessonData.storage_type = 'external';
      }
    }

    if (dto.embed_code) {
      lessonData.embed_code = dto.embed_code;
      lessonData.content_type = ContentType.EMBEDDED;
      lessonData.storage_type = 'embedded';
    }

    const lesson = await this.prisma.courseLesson.create({ data: lessonData });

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
    if (!lesson || lesson.course.instructor.user_id !== instructorUserId) {
      throw new ForbiddenException('Not authorized to edit this lesson');
    }
    const updated = await this.prisma.courseLesson.update({
      where: { id: lessonId },
      data: dto,
    });
    await this.onCurriculumChanged(lesson.course_id, instructorUserId);
    return updated;
  }

  async deleteLesson(lessonId: string, instructorUserId: string) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      include: { course: { include: { instructor: true } } },
    });
    if (!lesson || lesson.course.instructor.user_id !== instructorUserId) {
      throw new ForbiddenException('Not authorized to delete this lesson');
    }
    const deleted = await this.prisma.courseLesson.delete({
      where: { id: lessonId },
    });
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
    if (!course || course.instructor.user_id !== instructorUserId) {
      throw new ForbiddenException('Not authorised');
    }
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
      include: { lessons: { orderBy: { position: 'asc' } } },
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
      if (!lesson.is_free_preview) {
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

      const contentUrl = await this.contentService.generateContentUrl(
        lesson,
        userId,
      );

      let signedUrl = contentUrl;
      if (contentUrl && !contentUrl.includes('X-Amz-Signature')) {
        signedUrl = this.contentSecurity.generateSignedUrl(contentUrl, {
          userId,
          lessonId,
          courseId: lesson.course_id,
          ip: requestIp,
        });
      }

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

      return { url: signedUrl, content_type: lesson.content_type ?? 'youtube' };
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
