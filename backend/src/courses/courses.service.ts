import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  inRankOrder,
  parseSearch,
  searchCourseIds,
  type SearchMatches,
} from './course-search';
import { CacheService } from '../common/services/cache.service';
import { StorageService } from '../storage/storage.service';
import { CreateCourseDto } from './dto/create-course.dto';
import { UpdateCourseDto } from './dto/update-course.dto';
import { QueryCoursesDto } from './dto/query-courses.dto';
import {
  CourseStatus,
  KycStatus,
  UserRole,
  SortOrder,
  PriceRange,
} from '../common/enums';

import { CourseVersionsService } from '../learning/course-versions.service';
import {
  canPublish,
  courseReadiness,
  courseSlug,
  normaliseList,
  normaliseTags,
  ReadinessItem,
} from './course-rules';
import { isOwnUploadKey } from '../storage/upload-policy';
import { PUBLIC_INSTRUCTOR_SELECT } from '../common/privacy/public-selects';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import {
  QUEUE_NOTIFICATIONS,
  JOB_COURSE_PUBLISHED,
} from '../queue/queue.constants';
import { NotificationsInboxService } from '../notifications/inbox/notifications-inbox.service';
/** Plain words for each required checklist item, for the publish error message. */
const PUBLISH_NEEDS: Partial<Record<ReadinessItem['key'], string>> = {
  title: 'add a title',
  description: 'add a description',
  category: 'choose a category',
  lessons: 'add at least one visible lesson',
  lessonContent: 'give every visible lesson its video, file, link or text',
  mediaAlternatives:
    'add captions to every video lesson and a transcript to every audio lesson',
};

@Injectable()
export class CoursesService {
  private readonly logger = new Logger(CoursesService.name);

  constructor(
    private prisma: PrismaService,
    private cache: CacheService,
    private storage: StorageService,
    private versions: CourseVersionsService,
    @InjectQueue(QUEUE_NOTIFICATIONS) private notifications: Queue,
    @Optional() private inbox?: NotificationsInboxService,
  ) {}

  // ── Create ───────────────────────────────────────────────────────────────────

  async create(instructorUserId: string, dto: CreateCourseDto) {
    let profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
    });
    const user = await this.prisma.user.findUnique({
      where: { id: instructorUserId },
      select: { role: true },
    });

    if (!profile) {
      if (user?.role === UserRole.ADMIN) {
        profile = await this.prisma.instructorProfile.create({
          data: {
            user_id: instructorUserId,
            kyc_status: KycStatus.APPROVED,
            is_active: true,
          },
        });
      } else {
        throw new ForbiddenException(
          'You must have an approved instructor profile to create courses',
        );
      }
    } else if (
      !profile.is_active ||
      profile.kyc_status !== KycStatus.APPROVED
    ) {
      if (user?.role === UserRole.ADMIN) {
        profile = await this.prisma.instructorProfile.update({
          where: { id: profile.id },
          data: { is_active: true, kyc_status: KycStatus.APPROVED },
        });
      } else {
        throw new ForbiddenException(
          'Your instructor profile must be approved before creating courses',
        );
      }
    }

    const slug = courseSlug(dto.title, Math.random().toString(36).slice(2, 8));
    if (dto.thumbnail) this.assertThumbnail(dto.thumbnail, instructorUserId);
    if (dto.thumbnail_url)
      this.assertThumbnail(dto.thumbnail_url, instructorUserId);

    const course = await this.prisma.course.create({
      data: {
        title: dto.title,
        description: dto.description,
        price: dto.price ?? 0,
        category_id: dto.category_id,
        level: dto.level,
        language: dto.language,
        tags: normaliseTags(dto.tags ?? []),
        thumbnail: dto.thumbnail,
        thumbnail_url: dto.thumbnail_url ?? dto.thumbnail,
        estimated_hours: dto.estimated_hours,
        prerequisites: normaliseList(dto.prerequisites ?? []),
        learning_objectives: normaliseList(dto.learning_objectives ?? []),
        instructor_id: profile.id,
        slug,
        // ← defaults to 'draft' from schema — do NOT hardcode PUBLISHED
        // Instructors must explicitly publish via POST /:id/publish
      },
    });

    // No cache bust needed — new drafts don't appear in public browse
    return course;
  }

  // ── List (browse) ─────────────────────────────────────────────────────────────

  async findAll(query: QueryCoursesDto) {
    // Normalize key so ?page=1&limit=20 and ?limit=20&page=1 hit the same slot
    const sortedQuery = Object.fromEntries(
      Object.entries(query).sort(([a], [b]) => a.localeCompare(b)),
    );
    const cacheKey = `courses:list:${JSON.stringify(sortedQuery)}`;
    const cached = await this.cache.get(cacheKey);
    if (cached) return cached;

    const {
      search,
      category,
      level,
      language,
      priceRange,
      minPrice,
      maxPrice,
      minRating,
      sort = SortOrder.NEWEST,
      page = 1,
      limit = 20,
    } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.CourseWhereInput = { status: CourseStatus.PUBLISHED };

    if (category) {
      where.OR = [{ category: { slug: category } }, { category_id: category }];
    }
    if (level && level !== 'all') where.level = level;
    if (language && language !== 'all') where.language = language;

    // Price range filters
    if (priceRange === PriceRange.FREE) {
      where.price = { equals: 0 } as any;
    } else if (priceRange === PriceRange.UNDER_500) {
      where.price = { lte: 500 } as any;
    } else if (priceRange === PriceRange.BETWEEN_500_2000) {
      where.price = { gte: 500, lte: 2000 } as any;
    } else if (priceRange === PriceRange.OVER_2000) {
      where.price = { gte: 2000 } as any;
    } else if (minPrice !== undefined || maxPrice !== undefined) {
      where.price = {
        ...(minPrice !== undefined ? { gte: minPrice } : {}),
        ...(maxPrice !== undefined ? { lte: maxPrice } : {}),
      } as any;
    }

    // Full-text search, ranked, with a close-spelling fallback (course-search.ts).
    const parsed = parseSearch(search);
    let matches: SearchMatches | null = null;
    if (parsed) {
      matches = await searchCourseIds(this.prisma, parsed);
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        { id: { in: matches.ids } },
      ];
    }

    // Rating filter in the database, before paging, so every page and the total are right.
    if (minRating) {
      const rated = await this.prisma.courseReview.groupBy({
        by: ['course_id'],
        where: { is_hidden: false },
        having: { overall_rating: { _avg: { gte: minRating } } },
      });
      where.id = { in: rated.map((r) => r.course_id) };
    }

    let orderBy: Prisma.CourseOrderByWithRelationInput = { created_at: 'desc' };
    if (sort === SortOrder.PRICE_ASC) orderBy = { price: 'asc' };
    else if (sort === SortOrder.PRICE_DESC) orderBy = { price: 'desc' };
    else if (sort === SortOrder.POPULAR)
      orderBy = { purchases: { _count: 'desc' } };

    const include = {
      instructor: { select: PUBLIC_INSTRUCTOR_SELECT },
      category: true,
      _count: { select: { purchases: true, courseReviews: true } },
      courseReviews: {
        where: { is_hidden: false },
        select: { overall_rating: true },
      },
    } satisfies Prisma.CourseInclude;

    let data: Prisma.CourseGetPayload<{ include: typeof include }>[];
    let total: number;
    if (matches && !query.sort) {
      // Best match first: page through the ranked ids that pass the other filters.
      const passing = await this.prisma.course.findMany({
        where,
        select: { id: true },
      });
      const ranked = inRankOrder(passing, matches.ids);
      total = ranked.length;
      const pageIds = ranked.slice(skip, skip + limit).map((r) => r.id);
      const rows = await this.prisma.course.findMany({
        where: { id: { in: pageIds } },
        include,
      });
      data = inRankOrder(rows, pageIds);
    } else {
      [data, total] = await this.prisma.$transaction([
        this.prisma.course.findMany({
          where,
          include,
          skip,
          take: limit,
          orderBy,
        }),
        this.prisma.course.count({ where }),
      ]);
    }

    const formattedData = data.map((c) => {
      const ratings = c.courseReviews?.map((cr) => cr.overall_rating) ?? [];
      const avgRating =
        ratings.length > 0
          ? ratings.reduce((a, r) => a + r, 0) / ratings.length
          : 0;
      const { courseReviews, ...rest } = c;
      return {
        ...rest,
        avgRating: Math.round(avgRating * 10) / 10,
        _count: { ...c._count, reviews: ratings.length },
      };
    });

    const result = {
      data: formattedData,
      total,
      page,
      limit,
      // Present with a search: true when these are close spellings, not exact matches.
      ...(matches ? { fuzzy: matches.fuzzy } : {}),
    };
    await this.cache.set(cacheKey, result, 300); // 5-minute TTL
    return result;
  }

  // ── Detail ────────────────────────────────────────────────────────────────────

  async findOne(slug: string, requestingUserId?: string) {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        slug,
      );
    const where: Prisma.CourseWhereInput = isUuid
      ? { OR: [{ slug }, { id: slug }] }
      : { slug };

    const course = await this.prisma.course.findFirst({
      where,
      include: {
        instructor: { select: PUBLIC_INSTRUCTOR_SELECT },
        category: true,
        sections: { orderBy: { position: 'asc' } },
        lessons: {
          orderBy: { position: 'asc' },
          include: {
            materials: true,
            quiz: {
              select: {
                id: true,
                title: true,
                pass_score: true,
                time_limit: true,
                max_attempts: true,
                is_gating: true,
                _count: { select: { questions: true } },
              },
            },
          },
        },
        courseReviews: {
          where: { is_hidden: false },
          include: {
            user: {
              select: {
                id: true,
                first_name: true,
                last_name: true,
                image: true,
              },
            },
          },
          orderBy: { created_at: 'desc' },
          take: 10,
        },
        _count: { select: { purchases: true, courseReviews: true } },
      },
    });
    if (!course) throw new NotFoundException('Course not found');

    // Determine access level: is user the instructor, an admin, or an enrolled student?
    let hasFullAccess = false;
    let canEdit = false;
    if (requestingUserId) {
      if (course.instructor?.user_id === requestingUserId) {
        hasFullAccess = true;
        canEdit = true;
      } else {
        const user = await this.prisma.user.findUnique({
          where: { id: requestingUserId },
          select: { role: true },
        });
        if (user?.role === 'admin') {
          hasFullAccess = true;
          canEdit = true;
        } else {
          const purchase = await this.prisma.coursePurchase.findUnique({
            where: {
              access_revoked_at: null,
              user_id_course_id: {
                user_id: requestingUserId,
                course_id: course.id,
              },
            },
          });
          if (purchase) {
            hasFullAccess = true;
          }
        }
      }
    }

    // Drafts and archived courses are only shown to their instructor, admins and people
    // who already bought them (they keep learning after a course is archived).
    if (course.status !== CourseStatus.PUBLISHED && !hasFullAccess) {
      throw new NotFoundException('Course not found');
    }

    // Sanitize non-preview lessons and materials to prevent content theft
    const visibleLessons = canEdit
      ? course.lessons || []
      : (course.lessons || []).filter((l) => l.is_published !== false);
    const sanitizedLessons = visibleLessons.map((lesson) => {
      if (hasFullAccess || lesson.is_free_preview) {
        return lesson;
      }
      return {
        ...lesson,
        // A reading lesson's text is its content, so it is for buyers too.
        description: lesson.content_type === 'text' ? null : lesson.description,
        video_key: null,
        hls_key: null,
        youtube_video_id: null,
        external_url: null,
        embed_code: null,
        materials: (lesson.materials || []).map((mat) => {
          if (mat.is_free_preview) return mat;
          return { ...mat, file_url: null };
        }),
      };
    });

    const ratings = course.courseReviews?.map((cr) => cr.overall_rating) ?? [];
    const avgRating =
      ratings.length > 0
        ? ratings.reduce((a, r) => a + r, 0) / ratings.length
        : 0;

    return {
      ...course,
      lessons: sanitizedLessons,
      avgRating: Math.round(avgRating * 10) / 10,
      _count: { ...course._count, reviews: ratings.length },
    };
  }

  // ── Update (explicit allowlist — no mass assignment) ──────────────────────────

  async update(
    courseId: string,
    instructorUserId: string,
    dto: UpdateCourseDto,
  ) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: { instructor: true },
    });
    if (!course) throw new NotFoundException('Course not found');

    await this.assertCanEdit(course, instructorUserId);
    // A thumbnail sent back unchanged is not re-checked, so an admin can save the course.
    if (dto.thumbnail && dto.thumbnail !== course.thumbnail)
      this.assertThumbnail(dto.thumbnail, instructorUserId);
    if (dto.thumbnail_url && dto.thumbnail_url !== course.thumbnail_url)
      this.assertThumbnail(dto.thumbnail_url, instructorUserId);

    // Explicit field pick — instructor_id, slug cannot be changed directly
    const updated = await this.prisma.course.update({
      where: { id: courseId },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description }
          : {}),
        ...(dto.price !== undefined ? { price: dto.price } : {}),
        ...(dto.category_id !== undefined
          ? { category_id: dto.category_id ?? null }
          : {}),
        ...(dto.level !== undefined ? { level: dto.level } : {}),
        ...(dto.language !== undefined ? { language: dto.language } : {}),
        ...(dto.tags !== undefined ? { tags: normaliseTags(dto.tags) } : {}),
        ...(dto.thumbnail !== undefined
          ? {
              thumbnail: dto.thumbnail,
              thumbnail_url: dto.thumbnail_url ?? dto.thumbnail,
            }
          : {}),
        ...(dto.estimated_hours !== undefined
          ? { estimated_hours: dto.estimated_hours }
          : {}),
        ...(dto.prerequisites !== undefined
          ? { prerequisites: normaliseList(dto.prerequisites) }
          : {}),
        ...(dto.learning_objectives !== undefined
          ? { learning_objectives: normaliseList(dto.learning_objectives) }
          : {}),
      },
    });

    // Support status transition if requested in update payload
    const requestedStatus =
      dto.status || (dto.is_published ? CourseStatus.PUBLISHED : undefined);
    if (
      requestedStatus === CourseStatus.PUBLISHED &&
      course.status !== CourseStatus.PUBLISHED
    ) {
      return this.publishCourse(courseId, instructorUserId);
    } else if (
      requestedStatus === CourseStatus.ARCHIVED &&
      course.status !== CourseStatus.ARCHIVED
    ) {
      return this.archiveCourse(courseId, instructorUserId);
    } else if (
      requestedStatus === CourseStatus.DRAFT &&
      course.status !== CourseStatus.DRAFT
    ) {
      const drafted = await this.prisma.course.update({
        where: { id: courseId },
        data: { status: CourseStatus.DRAFT },
      });
      await this.cache.delPattern('courses:list:*');
      return drafted;
    }

    await this.cache.delPattern('courses:list:*');
    return updated;
  }

  // ── Publish / Archive (explicit status transitions) ───────────────────────────

  /** The course's instructor or an admin. Returns whether the user is an admin. */
  private async assertCanEdit(
    course: { instructor: { user_id: string } },
    userId: string,
  ): Promise<boolean> {
    if (course.instructor.user_id === userId) return false;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (user?.role !== UserRole.ADMIN)
      throw new ForbiddenException('You do not own this course');
    return true;
  }

  /** A thumbnail is the user's own upload in the thumbnail folder, or an https address. */
  private assertThumbnail(value: string, userId: string) {
    const ok = /^https:\/\//i.test(value)
      ? true
      : !/^http:\/\//i.test(value) &&
        isOwnUploadKey(value, userId, ['thumbnail']);
    if (!ok) {
      throw new BadRequestException(
        'Upload the thumbnail yourself, or give an https address',
      );
    }
  }

  private async loadForReadiness(courseId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: {
        instructor: true,
        sections: { select: { id: true, title: true } },
        lessons: {
          include: { textTracks: { select: { kind: true } } },
        },
      },
    });
    if (!course) throw new NotFoundException('Course not found');
    return course;
  }

  private readinessOf(
    course: Awaited<ReturnType<CoursesService['loadForReadiness']>>,
    isAdmin: boolean,
  ): ReadinessItem[] {
    return courseReadiness({
      title: course.title,
      description: course.description,
      category_id: course.category_id,
      thumbnail: course.thumbnail,
      thumbnail_url: course.thumbnail_url,
      price: Number(course.price),
      learning_objectives: course.learning_objectives,
      sections: course.sections,
      lessons: course.lessons.map((l) => ({
        ...l,
        trackKinds: l.textTracks.map((t) => t.kind),
      })),
      instructorApproved:
        isAdmin ||
        (course.instructor.kyc_status === KycStatus.APPROVED &&
          course.instructor.is_active),
    });
  }

  /** The publish checklist (docs/COURSE_FLOW.md §3). Its required items are what publish enforces. */
  async getReadiness(courseId: string, userId: string) {
    const course = await this.loadForReadiness(courseId);
    const isAdmin = await this.assertCanEdit(course, userId);
    const items = this.readinessOf(course, isAdmin);
    return { status: course.status, canPublish: canPublish(items), items };
  }

  async publishCourse(courseId: string, instructorUserId: string) {
    const course = await this.loadForReadiness(courseId);
    const isAdmin = await this.assertCanEdit(course, instructorUserId);

    if (course.status === CourseStatus.PUBLISHED) {
      return { message: 'Course is already published', course };
    }

    const items = this.readinessOf(course, isAdmin);
    const failing = items.filter((i) => i.required && !i.ok);
    if (failing.some((i) => i.key === 'instructorApproved')) {
      throw new ForbiddenException(
        'Your instructor profile must be approved before publishing courses',
      );
    }
    if (failing.length === 1 && failing[0].key === 'mediaAlternatives') {
      // WCAG 1.2.1 and 1.2.2 (phase 6, X-02); the same answer older apps already handle
      throw new BadRequestException({
        code: 'MEDIA_ALTERNATIVES_MISSING',
        message:
          'Add captions to every video lesson and a transcript to every audio lesson before publishing',
        lessons: failing[0].lessons,
      });
    }
    if (failing.length > 0) {
      throw new BadRequestException({
        code: 'COURSE_NOT_READY',
        message: `Before publishing: ${failing.map((i) => PUBLISH_NEEDS[i.key] ?? i.key).join('; ')}`,
        items: failing,
      });
    }

    await this.prisma.course.update({
      where: { id: courseId },
      data: { status: CourseStatus.PUBLISHED, last_published_at: new Date() },
    });
    // Snapshot the curriculum; a new version only when it changed (phase 4, L-06)
    await this.versions.recordPublished(courseId, instructorUserId);
    const published = await this.prisma.course.findUniqueOrThrow({
      where: { id: courseId },
    });

    await this.cache.delPattern('courses:list:*');
    await this.queueCoursePublishedEmail(courseId, published.title);
    return published;
  }

  /** Back to draft by its instructor or an admin. Buyers keep access. */
  async unpublishByOwner(courseId: string, userId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: { instructor: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    await this.assertCanEdit(course, userId);
    if (course.status !== CourseStatus.PUBLISHED) {
      throw new BadRequestException(
        'Only a published course can be unpublished',
      );
    }
    return this.unpublishCourse(courseId);
  }

  /** An archived course goes back to draft, so it can be edited and published again. */
  async restoreCourse(courseId: string, userId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: { instructor: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    await this.assertCanEdit(course, userId);
    if (course.status !== CourseStatus.ARCHIVED) {
      throw new BadRequestException('Only an archived course can be restored');
    }
    const restored = await this.prisma.course.update({
      where: { id: courseId },
      data: { status: CourseStatus.DRAFT },
    });
    await this.invalidateListCache();
    return restored;
  }

  /** Tells the instructor that an admin took their course out of the catalogue, and why. */
  async notifyTakenDown(
    courseId: string,
    status: 'draft' | 'archived',
    reason?: string,
  ) {
    try {
      const course = await this.prisma.course.findUnique({
        where: { id: courseId },
        select: {
          id: true,
          title: true,
          instructor: { select: { user_id: true } },
        },
      });
      if (!course) return;
      const what =
        status === 'archived' ? 'archived it' : 'moved it back to draft';
      await this.inbox?.notify(course.instructor.user_id, {
        type: 'course_status_changed',
        title: 'An admin changed your course',
        body: `An admin ${what}: "${course.title}" is no longer in the catalogue.${reason?.trim() ? ` Reason: ${reason.trim()}` : ''}`,
        link: `/instructor/courses/${course.id}`,
      });
    } catch (err) {
      this.logger.warn(
        `Could not notify the instructor of ${courseId}: ${(err as Error).message}`,
      );
    }
  }

  /** Tells the course's instructor it is live. A queue failure never undoes the publish. */
  private async queueCoursePublishedEmail(courseId: string, title: string) {
    try {
      const owner = await this.prisma.course.findUnique({
        where: { id: courseId },
        select: {
          instructor: {
            select: { user_id: true, user: { select: { email: true } } },
          },
        },
      });
      await this.inbox?.notifyEvent(
        owner?.instructor.user_id,
        'course_published',
        { title },
        '/instructor/courses',
      );
      const email = owner?.instructor.user.email;
      if (!email) return;
      await this.notifications.add(JOB_COURSE_PUBLISHED, {
        email,
        courseTitle: title,
        courseId,
      });
    } catch (err) {
      this.logger.warn(
        `Could not queue course-published email for ${courseId}: ${(err as Error).message}`,
      );
    }
  }

  /** Back to draft (admin). Students who bought it keep access; it leaves the catalogue. */
  async unpublishCourse(courseId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    const updated = await this.prisma.course.update({
      where: { id: courseId },
      data: { status: CourseStatus.DRAFT },
    });
    await this.invalidateListCache();
    return updated;
  }

  async invalidateListCache() {
    await this.cache.delPattern('courses:list:*');
  }

  async archiveCourse(courseId: string, instructorUserId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: { instructor: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    await this.assertCanEdit(course, instructorUserId);

    const archived = await this.prisma.course.update({
      where: { id: courseId },
      data: { status: CourseStatus.ARCHIVED },
    });

    await this.cache.delPattern('courses:list:*');
    return archived;
  }

  // ── Thumbnail upload URL ──────────────────────────────────────────────────────

  async getThumbnailUploadUrl(
    courseId: string,
    instructorUserId: string,
    contentType: string,
  ) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: { instructor: true },
    });
    if (!course) throw new NotFoundException('Course not found');

    const user = await this.prisma.user.findUnique({
      where: { id: instructorUserId },
      select: { role: true },
    });
    const isOwner = course.instructor.user_id === instructorUserId;
    const isAdmin = user?.role === 'admin';
    if (!isOwner && !isAdmin)
      throw new ForbiddenException('You do not own this course');

    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(contentType)) {
      throw new BadRequestException(
        'Only JPEG, PNG, WebP thumbnails are allowed',
      );
    }

    const ext = contentType.split('/')[1];
    const key = this.storage.buildKey('thumbnail', courseId, `thumb.${ext}`);
    const uploadUrl = await this.storage.getUploadUrl(
      'public',
      key,
      contentType,
    );

    // Optimistically save the key so it's available immediately after upload
    const imageUrl = this.storage.getPublicUrl(key);
    await this.prisma.course.update({
      where: { id: courseId },
      data: { thumbnail: key, thumbnail_url: imageUrl },
    });

    await this.cache.delPattern('courses:list:*');
    return { uploadUrl, imageUrl, key };
  }

  // ── Instructor courses ────────────────────────────────────────────────────────

  async findInstructorCourses(instructorUserId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
    });
    if (!profile) return [];
    return this.prisma.course.findMany({
      where: { instructor_id: profile.id },
      include: {
        lessons: true,
        _count: { select: { purchases: true, courseReviews: true } },
      },
      orderBy: { created_at: 'desc' },
    });
  }

  // ── Instructor analytics ──────────────────────────────────────────────────────

  async getInstructorAnalytics(instructorUserId: string) {
    const profile = await this.prisma.instructorProfile.findUnique({
      where: { user_id: instructorUserId },
    });
    if (!profile) throw new NotFoundException('Instructor profile not found');

    const courses = await this.prisma.course.findMany({
      where: { instructor_id: profile.id },
      include: {
        _count: { select: { purchases: true, courseReviews: true } },
        courseReviews: {
          where: { is_hidden: false },
          select: { overall_rating: true },
        },
        // Refunded or revoked sales are not revenue or enrolments.
        purchases: {
          where: { access_revoked_at: null },
          select: {
            amount_paid: true,
            completion_pct: true,
            completed_at: true,
            created_at: true,
          },
        },
      },
    });

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const analyticsPerCourse = courses.map((c) => {
      const ratings = c.courseReviews.map((r) => r.overall_rating);
      const avgRating =
        ratings.length > 0
          ? ratings.reduce((a, r) => a + r, 0) / ratings.length
          : 0;

      const totalRevenue = c.purchases.reduce(
        (sum, p) => sum + Number(p.amount_paid),
        0,
      );
      const revenueThisMonth = c.purchases
        .filter((p) => new Date(p.created_at) >= thirtyDaysAgo)
        .reduce((sum, p) => sum + Number(p.amount_paid), 0);

      const enrolledThisMonth = c.purchases.filter(
        (p) => new Date(p.created_at) >= thirtyDaysAgo,
      ).length;

      const completed = c.purchases.filter((p) => !!p.completed_at).length;
      const completionRate =
        c.purchases.length > 0
          ? Math.round((completed / c.purchases.length) * 100)
          : 0;

      const { purchases, courseReviews, ...courseRest } = c;
      return {
        ...courseRest,
        avgRating: Math.round(avgRating * 10) / 10,
        totalEnrollments: c.purchases.length,
        enrolledThisMonth,
        totalRevenue,
        revenueThisMonth,
        completionRate,
      };
    });

    const totalRevenue = analyticsPerCourse.reduce(
      (sum, c) => sum + c.totalRevenue,
      0,
    );
    const totalEnrollments = analyticsPerCourse.reduce(
      (sum, c) => sum + c.totalEnrollments,
      0,
    );
    const revenueThisMonth = analyticsPerCourse.reduce(
      (sum, c) => sum + c.revenueThisMonth,
      0,
    );
    const enrolledThisMonth = analyticsPerCourse.reduce(
      (sum, c) => sum + c.enrolledThisMonth,
      0,
    );

    return {
      summary: {
        totalCourses: courses.length,
        publishedCourses: courses.filter((c) => c.status === 'published')
          .length,
        totalEnrollments,
        enrolledThisMonth,
        totalRevenue,
        revenueThisMonth,
        avgRating:
          analyticsPerCourse.length > 0
            ? Math.round(
                (analyticsPerCourse.reduce((sum, c) => sum + c.avgRating, 0) /
                  analyticsPerCourse.length) *
                  10,
              ) / 10
            : 0,
      },
      courses: analyticsPerCourse,
    };
  }

  // ── Categories ────────────────────────────────────────────────────────────────

  async listCategories() {
    return this.prisma.category.findMany({ orderBy: { name: 'asc' } });
  }
}
