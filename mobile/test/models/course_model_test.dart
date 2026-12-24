import 'package:flutter_test/flutter_test.dart';
import 'package:axumia_learning/models/course_model.dart';

void main() {
  group('CourseModel.fromJson', () {
    test('reads avgRating, review and student counts and the category name', () {
      final course = CourseModel.fromJson({
        'id': 'c1',
        'title': 'Algebra',
        'price': '250.00',
        'status': 'published',
        'avgRating': 4.5,
        '_count': {'courseReviews': 3, 'purchases': 12},
        'category': {'name': 'Math'},
        'instructor': {
          'id': 'p1',
          'user_id': 'u1',
          'user': {'first_name': 'Abebe', 'last_name': 'Kebede'},
        },
      });
      expect(course.avgRating, 4.5);
      expect(course.reviewCount, 3);
      expect(course.totalStudents, 12);
      expect(course.price, 250.0);
      expect(course.isPublished, isTrue);
      expect(course.isFree, isFalse);
      expect(course.category, 'Math');
      expect(course.instructor?.userId, 'u1');
      expect(course.instructorName, 'Abebe Kebede');
    });

    test('falls back to avg_rating and treats drafts as unpublished', () {
      final course = CourseModel.fromJson({
        'id': 'c2',
        'price': 0,
        'status': 'draft',
        'avg_rating': '3.2',
      });
      expect(course.avgRating, 3.2);
      expect(course.isPublished, isFalse);
      expect(course.isFree, isTrue);
    });
  });

  group('CourseModel status and lists', () {
    test('reads the status, what learners will learn and the requirements', () {
      final c = CourseModel.fromJson({
        'id': 'c1',
        'title': 'Amharic',
        'price': 0,
        'status': 'archived',
        'learning_objectives': ['Read the fidel', ' ', 'Write your name'],
        'prerequisites': ['None'],
      });
      expect(c.isArchived, isTrue);
      expect(c.isDraft, isFalse);
      expect(c.learningObjectives, ['Read the fidel', 'Write your name']);
      expect(c.prerequisites, ['None']);
      final copy = c.withSections(const []);
      expect(copy.isArchived, isTrue);
      expect(copy.learningObjectives, hasLength(2));
    });

    test('defaults to a published course with empty lists', () {
      final c = CourseModel.fromJson({'id': 'c2', 'title': 'X', 'price': 10});
      expect(c.status, 'published');
      expect(c.learningObjectives, isEmpty);
      expect(c.prerequisites, isEmpty);
    });
  });

  group('LessonModel.fromJson', () {
    test('reads duration_s, preview, quiz and progress flags', () {
      final lesson = LessonModel.fromJson({
        'id': 'l1',
        'title': 'Intro',
        'content_type': 'text',
        'duration_s': 125,
        'is_free_preview': true,
        'requires_progress': false,
        'quiz': {'id': 'q1'},
        'section_id': 's1',
      });
      expect(lesson.durationSeconds, 125);
      expect(lesson.durationMinutes, 3);
      expect(lesson.isPreview, isTrue);
      expect(lesson.isReading, isTrue);
      expect(lesson.completesByHand, isTrue);
      expect(lesson.hasQuiz, isTrue);
      expect(lesson.sectionId, 's1');
    });

    test('defaults to a video that completes by watching', () {
      final lesson = LessonModel.fromJson({'id': 'l2'});
      expect(lesson.contentType, 'video');
      expect(lesson.durationMinutes, 0);
      expect(lesson.completesByHand, isFalse);
      expect(lesson.hasQuiz, isFalse);
    });
  });

  group('CourseModel.buildSections', () {
    test('sorts sections by position and puts flat lessons into them', () {
      final sections = CourseModel.buildSections(
        [
          {'id': 's2', 'title': 'Second', 'position': 2},
          {'id': 's1', 'title': 'First', 'position': 1},
        ],
        [
          {'id': 'a', 'section_id': 's1'},
          {'id': 'b', 'section_id': 's2'},
          {'id': 'c', 'section_id': 's1'},
          {'id': 'd'},
        ],
      );
      expect(sections.map((s) => s.id), ['s1', 's2', 'curriculum']);
      expect(sections[0].lessons.map((l) => l.id), ['a', 'c']);
      expect(sections[1].lessons.map((l) => l.id), ['b']);
      expect(sections[2].lessons.map((l) => l.id), ['d']);
    });

    test('makes one section when the course has no sections', () {
      final sections = CourseModel.buildSections(null, [
        {'id': 'a'},
      ]);
      expect(sections, hasLength(1));
      expect(sections.single.lessons.single.id, 'a');
    });

    test('returns nothing for a course without lessons', () {
      expect(CourseModel.buildSections(null, null), isEmpty);
    });
  });

  test('CourseProgressModel.fromJson reads completed and locked lessons', () {
    final progress = CourseProgressModel.fromJson({
      'purchaseId': 'p9',
      'completionPct': 50,
      'completedLessons': 1,
      'totalLessons': 2,
      'courseCompleted': false,
      'progressMap': {
        'a': {'completed': true, 'pct': 100, 'watchedS': 300},
        'b': {'completed': false, 'pct': 0, 'watchedS': 42},
      },
      'sections': [
        {'id': 's1', 'title': 'One', 'position': 0},
      ],
      'lessons': [
        {'id': 'a', 'section_id': 's1'},
        {'id': 'b', 'section_id': 's1', 'is_locked': true},
      ],
    });
    expect(progress.purchaseId, 'p9');
    expect(progress.completionPct, 50);
    expect(progress.completedLessonIds, {'a'});
    expect(progress.lockedLessonIds, {'b'});
    expect(progress.sections.single.lessons, hasLength(2));
    expect(progress.courseCompleted, isFalse);
    expect(progress.watchedSeconds, {'a': 300, 'b': 42});
  });

  test('CourseProgressModel.fromJson tolerates a missing or odd progressMap', () {
    final progress = CourseProgressModel.fromJson({
      'purchaseId': 'p1',
      'completionPct': '33',
      'progressMap': {'a': 'oops', 'b': {'completed': false}},
    });
    expect(progress.completionPct, 33);
    expect(progress.watchedSeconds, isEmpty);
    expect(progress.completedLessonIds, isEmpty);
  });

  test('CourseProgressModel.fromJson reads a staff preview without a purchase', () {
    final preview = CourseProgressModel.fromJson({
      'purchaseId': null,
      'owned': true,
      'staffPreview': true,
      'completionPct': 0,
      'progressMap': <String, dynamic>{},
    });
    expect(preview.purchaseId, isEmpty);
    expect(preview.staffPreview, isTrue);
    expect(preview.owned, isTrue);

    final learner = CourseProgressModel.fromJson({'purchaseId': 'p1'});
    expect(learner.staffPreview, isFalse);
    expect(learner.owned, isTrue);

    expect(CourseProgressModel.fromJson({'purchaseId': null}).owned, isFalse);
  });

  group('CourseProgressModel.resumePosition', () {
    test('resumes where the learner stopped', () {
      expect(
        CourseProgressModel.resumePosition(watchedSeconds: 120, completed: false, durationSeconds: 600),
        120,
      );
    });

    test('starts over for finished, barely started or nearly finished lessons', () {
      expect(CourseProgressModel.resumePosition(watchedSeconds: 120, completed: true), 0);
      expect(CourseProgressModel.resumePosition(watchedSeconds: 3, completed: false), 0);
      expect(
        CourseProgressModel.resumePosition(watchedSeconds: 595, completed: false, durationSeconds: 600),
        0,
      );
    });

    test('resumes when the duration is unknown', () {
      expect(CourseProgressModel.resumePosition(watchedSeconds: 90, completed: false), 90);
    });
  });

  group('CourseProgressModel.resumeLesson', () {
    final lessons = [
      LessonModel(id: 'a', title: 'A'),
      LessonModel(id: 'b', title: 'B'),
      LessonModel(id: 'c', title: 'C', isLocked: true),
    ];

    test('opens the first lesson that is neither done nor locked', () {
      final l = CourseProgressModel.resumeLesson(lessons, completedIds: {'a'});
      expect(l?.id, 'b');
    });

    test('skips lessons locked by the progress response', () {
      final l = CourseProgressModel.resumeLesson(lessons, completedIds: {'a'}, lockedIds: {'b'});
      // Every open lesson is done or locked: fall back to the first unlocked one.
      expect(l?.id, 'a');
    });

    test('returns null for a course without lessons', () {
      expect(CourseProgressModel.resumeLesson(const []), isNull);
    });
  });

  group('EnrolledCourseModel.fromJson', () {
    test('reads completion_pct', () {
      final e = EnrolledCourseModel.fromJson({
        'id': 'p1',
        'completion_pct': '40',
        'course': {'id': 'c1', 'price': 0},
      });
      expect(e.purchaseId, 'p1');
      expect(e.progressPct, 40);
      expect(e.completed, isFalse);
      expect(e.course.id, 'c1');
    });

    test('is completed when completed_at is set', () {
      final e = EnrolledCourseModel.fromJson({
        'id': 'p2',
        'completion_pct': 90,
        'completed_at': '2026-01-01T00:00:00Z',
        'course': {'id': 'c1'},
      });
      expect(e.completed, isTrue);
    });
  });
}
