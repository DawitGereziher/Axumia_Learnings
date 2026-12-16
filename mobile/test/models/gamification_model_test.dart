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
}
