import '../core/constants/api_constants.dart';

double _toDouble(dynamic value, [double fallback = 0.0]) =>
    value == null ? fallback : (double.tryParse(value.toString()) ?? fallback);

int _toInt(dynamic value, [int fallback = 0]) {
  if (value == null) return fallback;
  if (value is num) return value.toInt();
  return int.tryParse(value.toString()) ??
      double.tryParse(value.toString())?.toInt() ??
      fallback;
}

Map<String, dynamic> _asMap(dynamic value) =>
    value is Map ? Map<String, dynamic>.from(value) : <String, dynamic>{};

class CourseModel {
  final String id;
  final String title;
  final String? slug;
  final String? description;
  final double price;
  final String? thumbnail;
  final bool isPublished;
  final double avgRating;
  final int reviewCount;
  final int totalStudents;
  final String? category;
  final CourseInstructorModel? instructor;
  final List<CourseSectionModel> sections;

  /// draft, published or archived. Buyers still open an archived course.
  final String status;
  final List<String> learningObjectives;
  final List<String> prerequisites;

  CourseModel({
    required this.id,
    required this.title,
    this.slug,
    this.description,
    required this.price,
    this.thumbnail,
    this.isPublished = true,
    this.avgRating = 0.0,
    this.reviewCount = 0,
    this.totalStudents = 0,
    this.category,
    this.instructor,
    this.sections = const [],
    this.status = 'published',
    this.learningObjectives = const [],
    this.prerequisites = const [],
  });

  bool get isFree => price == 0;
  bool get isArchived => status == 'archived';
  bool get isDraft => status == 'draft';
  String? get instructorName => instructor?.name;

  /// Every lesson in curriculum order.
  List<LessonModel> get allLessons => [for (final s in sections) ...s.lessons];

  String? get fullThumbnailUrl {
    if (thumbnail == null || thumbnail!.isEmpty) return null;
    if (thumbnail!.startsWith('http://') || thumbnail!.startsWith('https://')) {
      return thumbnail;
    }
    return '${ApiConstants.r2PublicDomain}/${thumbnail!.replaceAll(RegExp(r'^/+'), '')}';
  }

  /// A copy with another curriculum, e.g. the one the progress endpoint returns for a buyer.
  CourseModel withSections(List<CourseSectionModel> newSections) => CourseModel(
        id: id,
        title: title,
        slug: slug,
        description: description,
        price: price,
        thumbnail: thumbnail,
        isPublished: isPublished,
        avgRating: avgRating,
        reviewCount: reviewCount,
        totalStudents: totalStudents,
        category: category,
        instructor: instructor,
        sections: newSections,
        status: status,
        learningObjectives: learningObjectives,
        prerequisites: prerequisites,
      );

  factory CourseModel.fromJson(Map<String, dynamic> json) {
    final count = _asMap(json['_count']);
    final category = json['category'];
    return CourseModel(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? 'Untitled Course',
      slug: json['slug']?.toString(),
      description: json['description']?.toString(),
      price: _toDouble(json['price']),
      thumbnail: json['thumbnail']?.toString() ??
          json['thumbnail_url']?.toString() ??
          json['cover_image']?.toString(),
      isPublished: json['status'] != null
          ? json['status'] == 'published'
          : json['is_published'] == true,
      // The API sends avgRating; older payloads used avg_rating.
      avgRating: _toDouble(json['avgRating'] ?? json['avg_rating']),
      reviewCount: _toInt(count['courseReviews'] ?? count['reviews']),
      totalStudents: count.isNotEmpty
          ? _toInt(count['purchases'])
          : _toInt(json['total_students']),
      category: category is Map ? category['name']?.toString() : null,
      instructor: json['instructor'] is Map
          ? CourseInstructorModel.fromJson(
              Map<String, dynamic>.from(json['instructor'] as Map))
          : null,
      sections: buildSections(json['sections'], json['lessons']),
      status: json['status']?.toString() ??
          (json['is_published'] == false ? 'draft' : 'published'),
      learningObjectives: _strings(json['learning_objectives']),
      prerequisites: _strings(json['prerequisites']),
    );
  }

  static List<String> _strings(dynamic value) => value is List
      ? value
          .map((v) => v?.toString().trim() ?? '')
          .where((v) => v.isNotEmpty)
          .toList()
      : const [];

  /// Puts the flat lesson list into its sections. The API sends sections without lessons and
  /// lessons with a section_id; lessons without a known section go into a section of their own.
  static List<CourseSectionModel> buildSections(
      dynamic rawSections, dynamic rawLessons) {
    final parsedSections = (rawSections is List ? rawSections : const [])
        .whereType<Map>()
        .map((s) => CourseSectionModel.fromJson(Map<String, dynamic>.from(s)))
        .toList()
      ..sort((a, b) => a.order.compareTo(b.order));

    final flatLessons = (rawLessons is List ? rawLessons : const [])
        .whereType<Map>()
        .map((l) => LessonModel.fromJson(Map<String, dynamic>.from(l)))
        .toList();

    if (flatLessons.isEmpty) return parsedSections;
    if (parsedSections.isEmpty) {
      return [
        CourseSectionModel(
            id: 'curriculum',
            title: 'Course Curriculum',
            order: 0,
            lessons: flatLessons),
      ];
    }

    final sectionIds = parsedSections.map((s) => s.id).toSet();
    final result = parsedSections.map((sec) {
      if (sec.lessons.isNotEmpty) return sec;
      return sec.copyWith(
          lessons: flatLessons.where((l) => l.sectionId == sec.id).toList());
    }).toList();
    final orphans = flatLessons
        .where((l) => l.sectionId == null || !sectionIds.contains(l.sectionId))
        .toList();
    if (orphans.isNotEmpty) {
      result.add(CourseSectionModel(
          id: 'curriculum',
          title: 'Course Curriculum',
          order: result.length,
          lessons: orphans));
    }
    return result;
  }
}

class CourseInstructorModel {
  final String id;
  final String? userId;
  final String name;
  final String? avatar;
  final String? headline;

  CourseInstructorModel({
    required this.id,
    this.userId,
    required this.name,
    this.avatar,
    this.headline,
  });

  factory CourseInstructorModel.fromJson(Map<String, dynamic> json) {
    final u = json['user'];
    final name = u is Map
        ? '${u['first_name'] ?? ''} ${u['last_name'] ?? ''}'.trim()
        : 'Instructor';
    return CourseInstructorModel(
      id: json['id']?.toString() ?? '',
      userId: json['user_id']?.toString() ??
          (u is Map ? u['id']?.toString() : null),
      name: name.isNotEmpty ? name : 'Instructor',
      avatar: u is Map ? u['image']?.toString() : null,
      headline: json['headline']?.toString(),
    );
  }
}

class CourseSectionModel {
  final String id;
  final String title;
  final int order;
  final List<LessonModel> lessons;

  CourseSectionModel({
    required this.id,
    required this.title,
    required this.order,
    this.lessons = const [],
  });

  CourseSectionModel copyWith({
    String? id,
    String? title,
    int? order,
    List<LessonModel>? lessons,
  }) {
    return CourseSectionModel(
      id: id ?? this.id,
      title: title ?? this.title,
      order: order ?? this.order,
      lessons: lessons ?? this.lessons,
    );
  }

  factory CourseSectionModel.fromJson(Map<String, dynamic> json) {
    return CourseSectionModel(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? 'Section',
      order: _toInt(json['position'] ?? json['order']),
      lessons: (json['lessons'] is List ? json['lessons'] as List : const [])
          .whereType<Map>()
          .map((l) => LessonModel.fromJson(Map<String, dynamic>.from(l)))
          .toList(),
    );
  }
}

class LessonMaterialModel {
  final String id;
  final String title;

  /// Empty when the server withholds it (the course is not owned and the file is not a preview).
  final String fileUrl;
  final String? fileType;
  final int? fileSize;

  LessonMaterialModel({
    required this.id,
    required this.title,
    required this.fileUrl,
    this.fileType,
    this.fileSize,
  });

  factory LessonMaterialModel.fromJson(Map<String, dynamic> json) {
    return LessonMaterialModel(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? 'Resource File',
      fileUrl: json['file_url']?.toString() ?? '',
      fileType:
          json['file_type']?.toString() ?? json['material_type']?.toString(),
      fileSize: int.tryParse(json['file_size']?.toString() ?? ''),
    );
  }
}

class LessonModel {
  final String id;
  final String title;

  /// Reading lessons keep their text here.
  final String? description;

  /// video | youtube | pdf | document | audio | text | link | embedded | quiz | package
  final String contentType;
  final int durationSeconds;
  final bool isPreview;
  final bool isCompleted;

  /// Locked behind a quiz the learner has not passed yet (sent with course progress).
  final bool isLocked;

  /// False for lessons the learner marks done; video and audio complete by being watched.
  final bool requiresProgress;
  final bool hasQuiz;
  final String? sectionId;
  final List<LessonMaterialModel> materials;

  LessonModel({
    required this.id,
    required this.title,
    this.description,
    this.contentType = 'video',
    this.durationSeconds = 0,
    this.isPreview = false,
    this.isCompleted = false,
    this.isLocked = false,
    this.requiresProgress = true,
    this.hasQuiz = false,
    this.sectionId,
    this.materials = const [],
  });

  int get durationMinutes =>
      durationSeconds <= 0 ? 0 : (durationSeconds / 60).ceil();
  bool get isReading => contentType == 'text';
  bool get isPackage => contentType == 'package';

  /// Lessons the learner ticks as done themselves.
  bool get completesByHand => !requiresProgress;

  factory LessonModel.fromJson(Map<String, dynamic> json) {
    return LessonModel(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? 'Lesson',
      description: json['description']?.toString(),
      contentType: json['content_type']?.toString() ?? 'video',
      durationSeconds: _toInt(json['duration_s']),
      isPreview: json['is_free_preview'] == true || json['is_preview'] == true,
      isCompleted: json['is_completed'] == true,
      isLocked: json['is_locked'] == true,
      requiresProgress: json['requires_progress'] != false,
      hasQuiz: json['quiz'] is Map,
      sectionId: json['section_id']?.toString(),
      materials:
          (json['materials'] is List ? json['materials'] as List : const [])
              .whereType<Map>()
              .map((m) =>
                  LessonMaterialModel.fromJson(Map<String, dynamic>.from(m)))
              .toList(),
    );
  }
}

/// GET /api/courses/:id/progress for a learner who owns the course.
class CourseProgressModel {
  /// Empty during a staff preview (the course's instructor or an admin), which has no purchase.
  final String purchaseId;

  /// The course's instructor or an admin opening it: the lessons are open, nothing is recorded.
  final bool staffPreview;
  final int completionPct;
  final int completedLessons;
  final int totalLessons;
  final bool courseCompleted;
  final Set<String> completedLessonIds;
  final Set<String> lockedLessonIds;

  /// Seconds watched per lesson (progressMap[lessonId].watchedS), to resume playback.
  final Map<String, int> watchedSeconds;
  final List<CourseSectionModel> sections;

  /// Whether the course is open to this user: a purchase, or a staff preview.
  bool get owned => purchaseId.isNotEmpty || staffPreview;

  CourseProgressModel({
    required this.purchaseId,
    this.staffPreview = false,
    this.completionPct = 0,
    this.completedLessons = 0,
    this.totalLessons = 0,
    this.courseCompleted = false,
    this.completedLessonIds = const {},
    this.lockedLessonIds = const {},
    this.watchedSeconds = const {},
    this.sections = const [],
  });

  factory CourseProgressModel.fromJson(Map<String, dynamic> json) {
    final completed = <String>{};
    final watched = <String, int>{};
    final map = json['progressMap'];
    if (map is Map) {
      map.forEach((id, value) {
        if (value is! Map) return;
        if (value['completed'] == true) completed.add(id.toString());
        final seconds = _toInt(value['watchedS']);
        if (seconds > 0) watched[id.toString()] = seconds;
      });
    }
    final locked = <String>{};
    final lessons = json['lessons'];
    if (lessons is List) {
      for (final l in lessons.whereType<Map>()) {
        if (l['is_locked'] == true && l['id'] != null) {
          locked.add(l['id'].toString());
        }
      }
    }
    return CourseProgressModel(
      purchaseId: json['purchaseId']?.toString() ?? '',
      staffPreview: json['staffPreview'] == true,
      completionPct: _toInt(json['completionPct']),
      completedLessons: _toInt(json['completedLessons']),
      totalLessons: _toInt(json['totalLessons']),
      courseCompleted: json['courseCompleted'] == true,
      completedLessonIds: completed,
      lockedLessonIds: locked,
      watchedSeconds: watched,
      sections: CourseModel.buildSections(json['sections'], json['lessons']),
    );
  }

  /// Where to resume a lesson, in seconds: 0 when it is finished, barely started or watched to
  /// within 10 seconds of its end (the same rule as the web player).
  static int resumePosition({
    required int watchedSeconds,
    required bool completed,
    int durationSeconds = 0,
  }) {
    if (completed || watchedSeconds < 5) return 0;
    if (durationSeconds > 0 && watchedSeconds >= durationSeconds - 10) return 0;
    return watchedSeconds;
  }

  /// The lesson to open when a learner comes back: the first one that is neither done nor
  /// locked, else the first unlocked one, else the first one. Null for a course with no lessons.
  static LessonModel? resumeLesson(
    List<LessonModel> lessons, {
    Set<String> completedIds = const {},
    Set<String> lockedIds = const {},
  }) {
    if (lessons.isEmpty) return null;
    bool locked(LessonModel l) => l.isLocked || lockedIds.contains(l.id);
    for (final l in lessons) {
      if (!completedIds.contains(l.id) && !locked(l)) return l;
    }
    for (final l in lessons) {
      if (!locked(l)) return l;
    }
    return lessons.first;
  }
}

class EnrolledCourseModel {
  final String purchaseId;
  final CourseModel course;
  final double progressPct;
  final bool completed;

  EnrolledCourseModel({
    required this.purchaseId,
    required this.course,
    required this.progressPct,
    required this.completed,
  });

  factory EnrolledCourseModel.fromJson(Map<String, dynamic> json) {
    // The purchase row carries completion_pct (0-100) and completed_at.
    final pct = _toDouble(json['completion_pct'] ?? json['progress']);
    return EnrolledCourseModel(
      purchaseId: json['id']?.toString() ?? '',
      course: CourseModel.fromJson(_asMap(json['course'])),
      progressPct: pct,
      completed: json['completed_at'] != null || pct >= 100,
    );
  }
}
