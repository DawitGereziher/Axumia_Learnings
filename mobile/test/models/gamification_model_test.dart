import 'package:flutter_test/flutter_test.dart';
import 'package:axumia_learning/models/gamification_model.dart';

UserGamificationStatsModel _stats(int totalXp, int level, int? nextLevelXp) =>
    UserGamificationStatsModel.fromJson({
      'total_xp': totalXp,
      'level': level,
      'current_streak': 0,
      'longest_streak': 0,
      'next_level_xp': nextLevelXp,
      'badges': [],
    });

void main() {
  group('UserGamificationStatsModel.levelProgress', () {
    test('measures from the current level threshold to the next', () {
      // Level 3 starts at 250 XP and level 4 at 500: 375 XP is halfway.
      expect(_stats(375, 3, 500).levelProgress, closeTo(0.5, 1e-9));
    });

    test('is empty at the start of a level', () {
      expect(_stats(100, 2, 250).levelProgress, 0.0);
      expect(_stats(0, 1, 100).levelProgress, 0.0);
    });

    test('stays between 0 and 1', () {
      expect(_stats(90, 2, 250).levelProgress, 0.0);
      expect(_stats(300, 2, 250).levelProgress, 1.0);
    });

    test('is full at the top level', () {
      expect(_stats(9000, 8, null).levelProgress, 1.0);
    });
  });

  test('levelThreshold mirrors the API table', () {
    expect(levelThreshold(1), 0);
    expect(levelThreshold(5), 1000);
    expect(levelThreshold(8), 8000);
    expect(levelThreshold(0), 0);
    expect(levelThreshold(99), 8000);
  });

  test('LeaderboardEntryModel.fromJson reads the API row', () {
    final e = LeaderboardEntryModel.fromJson({
      'rank': 2,
      'name': 'Abebe K.',
      'avatar': null,
      'total_xp': 1200,
      'level': 5,
      'current_streak': 3,
    });
    expect(e.rank, 2);
    expect(e.name, 'Abebe K.');
    expect(e.avatar, isNull);
    expect(e.totalXp, 1200);
    expect(e.level, 5);
    expect(e.currentStreak, 3);
    expect(e.isTop3, isTrue);
  });

  group('leaderboards', () {
    test('parses a learner board with anonymous rows', () {
      final page = LeaderboardPage.parse(
        {
          'period': 'week',
          'resets_at': '2026-12-27T21:00:00.000Z',
          'total_ranked': 2,
          'entries': [
            {'rank': 1, 'name': 'Abebe K.', 'avatar': null, 'anonymous': false, 'xp': 480, 'level': 4, 'current_streak': 6, 'is_me': true},
            {'rank': 2, 'name': null, 'avatar': null, 'anonymous': true, 'xp': 300, 'level': 3, 'current_streak': 0, 'is_me': false},
          ],
        },
        LearnerBoardEntry.fromJson,
      );
      expect(page.period, 'week');
      expect(page.totalRanked, 2);
      expect(page.resetsAt, DateTime.parse('2026-12-27T21:00:00.000Z'));
      expect(page.entries.first.isMe, isTrue);
      expect(page.entries.last.anonymous, isTrue);
      expect(page.entries.last.name, isNull);
    });

    test('parses instructor rows and my standing', () {
      final row = InstructorBoardEntry.fromJson({
        'rank': 1,
        'instructor_id': 'p1',
        'name': 'Hana Girma',
        'score': 412,
        'average_rating': 4.8,
        'review_count': 37,
        'learners': 21,
        'course_completions': 6,
        'sessions_delivered': 9,
      });
      expect(row.averageRating, 4.8);
      expect(row.isMe, isFalse);

      final me = MyLeaderboardStanding.fromJson({
        'learner': [
          {'period': 'week', 'status': 'hidden', 'xp': 120, 'rank': 4, 'total_ranked': 10, 'xp_to_next_rank': 15},
        ],
        'instructor': [
          {
            'period': 'month',
            'status': 'ranked',
            'score': 88,
            'rank': 2,
            'total_ranked': 5,
            'breakdown': {'lessons_completed': 12, 'quality_factor': 0.92},
          },
        ],
      });
      expect(me.learnerFor('week')?.status, 'hidden');
      expect(me.learnerFor('week')?.xpToNextRank, 15);
      expect(me.learnerFor('month'), isNull);
      expect(me.instructorFor('month')?.count('lessons_completed'), 12);
      expect(me.instructorFor('month')?.qualityFactor, closeTo(0.92, 1e-9));
    });

    test('a learner without a teaching profile has no instructor standing', () {
      final me = MyLeaderboardStanding.fromJson({'learner': [], 'instructor': null});
      expect(me.instructor, isNull);
      expect(me.instructorFor('month'), isNull);
    });

    test('reads leaderboard preferences, limited for minors', () {
      final prefs = LeaderboardPreferences.fromJson({
        'learner_visibility': 'public',
        'effective_learner_visibility': 'anonymous',
        'minor_limited': true,
        'instructor_visible': true,
        'is_instructor': false,
      });
      expect(prefs.effectiveLearnerVisibility, 'anonymous');
      expect(prefs.minorLimited, isTrue);
    });
  });
}
