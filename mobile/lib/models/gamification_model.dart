class BadgeModel {
  final String id;
  final String label;
  final String description;
  final String icon;
  final bool earned;
  final DateTime? earnedAt;

  BadgeModel({
    required this.id,
    required this.label,
    required this.description,
    required this.icon,
    required this.earned,
    this.earnedAt,
  });

  factory BadgeModel.fromJson(Map<String, dynamic> json) {
    return BadgeModel(
      id: json['id']?.toString() ?? '',
      label: json['label']?.toString() ?? '',
      description: json['description']?.toString() ?? '',
      icon: json['icon']?.toString() ?? '🎯',
      earned: json['earned'] == true,
      earnedAt: json['earned_at'] != null ? DateTime.tryParse(json['earned_at']) : null,
    );
  }
}

/// XP needed to reach each level (index 0 is level 1). Mirrors LEVEL_THRESHOLDS in the API's
/// gamification service; keep the two in step.
const List<int> kLevelThresholds = [0, 100, 250, 500, 1000, 2000, 4000, 8000];

/// The XP at which [level] starts; levels outside the table use the nearest end.
int levelThreshold(int level) {
  final index = (level - 1).clamp(0, kLevelThresholds.length - 1).toInt();
  return kLevelThresholds[index];
}

class UserGamificationStatsModel {
  final int totalXp;
  final int level;
  final int currentStreak;
  final int longestStreak;
  final int? nextLevelXp;
  final List<BadgeModel> badges;

  UserGamificationStatsModel({
    required this.totalXp,
    required this.level,
    required this.currentStreak,
    required this.longestStreak,
    this.nextLevelXp,
    required this.badges,
  });

  String get levelTitle {
    const titles = ['Newcomer', 'Learner', 'Student', 'Scholar', 'Expert', 'Master', 'Legend', 'Champion'];
    if (level >= 1 && level <= titles.length) {
      return titles[level - 1];
    }
    return 'Champion';
  }

  /// XP at which the current level started.
  int get currentLevelXp => levelThreshold(level);

  /// Share of the way from the current level's threshold to the next one, 0 to 1.
  /// Full at the top level, where the API sends no next_level_xp.
  double get levelProgress {
    final next = nextLevelXp;
    if (next == null) return 1.0;
    final floor = currentLevelXp;
    final span = next - floor;
    if (span <= 0) return 1.0;
    return ((totalXp - floor) / span).clamp(0.0, 1.0).toDouble();
  }

  factory UserGamificationStatsModel.fromJson(Map<String, dynamic> json) {
    final rawBadges = json['badges'];
    final parsedBadges = rawBadges is List
        ? rawBadges.map((b) => BadgeModel.fromJson(b)).toList()
        : <BadgeModel>[];

    return UserGamificationStatsModel(
      totalXp: int.tryParse(json['total_xp']?.toString() ?? '0') ?? 0,
      level: int.tryParse(json['level']?.toString() ?? '1') ?? 1,
      currentStreak: int.tryParse(json['current_streak']?.toString() ?? '0') ?? 0,
      longestStreak: int.tryParse(json['longest_streak']?.toString() ?? '0') ?? 0,
      nextLevelXp: json['next_level_xp'] != null ? int.tryParse(json['next_level_xp'].toString()) : null,
      badges: parsedBadges,
    );
  }
}

class LeaderboardEntryModel {
  final int rank;
  final String name;
  final String? avatar;
  final int totalXp;
  final int level;
  final int currentStreak;

  LeaderboardEntryModel({
    required this.rank,
    required this.name,
    this.avatar,
    required this.totalXp,
    required this.level,
    required this.currentStreak,
  });

  bool get isTop3 => rank <= 3;

  String get levelTitle {
    const titles = ['Newcomer', 'Learner', 'Student', 'Scholar', 'Expert', 'Master', 'Legend', 'Champion'];
    if (level >= 1 && level <= titles.length) {
      return titles[level - 1];
    }
    return 'Champion';
  }

  /// GET /api/gamification/leaderboard rows: {rank, name, avatar, total_xp, level, current_streak}.
  factory LeaderboardEntryModel.fromJson(Map<String, dynamic> json) {
    final avatar = json['avatar']?.toString();
    return LeaderboardEntryModel(
      rank: int.tryParse(json['rank']?.toString() ?? '0') ?? 0,
      name: json['name']?.toString() ?? 'Anonymous',
      avatar: avatar == null || avatar.isEmpty ? null : avatar,
      totalXp: int.tryParse(json['total_xp']?.toString() ?? '0') ?? 0,
      level: int.tryParse(json['level']?.toString() ?? '1') ?? 1,
      currentStreak: int.tryParse(json['current_streak']?.toString() ?? '0') ?? 0,
    );
  }
}

// ─── Leaderboards (docs/LEADERBOARD.md) ──────────────────────────────────────

int _int(dynamic v, [int fallback = 0]) => int.tryParse(v?.toString() ?? '') ?? fallback;
int? _intOrNull(dynamic v) => v == null ? null : int.tryParse(v.toString());
double? _doubleOrNull(dynamic v) => v == null ? null : double.tryParse(v.toString());
Map<String, dynamic> _map(dynamic v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};
List<Map<String, dynamic>> _list(dynamic v) =>
    v is List ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : <Map<String, dynamic>>[];

/// A row of GET /api/leaderboards/learners. Anonymous rows have no name or photo.
class LearnerBoardEntry {
  final int rank;
  final String? name;
  final String? avatar;
  final bool anonymous;
  final int xp;
  final int level;
  final int currentStreak;
  final bool isMe;

  LearnerBoardEntry({
    required this.rank,
    this.name,
    this.avatar,
    required this.anonymous,
    required this.xp,
    required this.level,
    required this.currentStreak,
    required this.isMe,
  });

  factory LearnerBoardEntry.fromJson(Map<String, dynamic> json) {
    final avatar = json['avatar']?.toString();
    return LearnerBoardEntry(
      rank: _int(json['rank']),
      name: json['name']?.toString(),
      avatar: avatar == null || avatar.isEmpty ? null : avatar,
      anonymous: json['anonymous'] == true,
      xp: _int(json['xp']),
      level: _int(json['level'], 1),
      currentStreak: _int(json['current_streak']),
      isMe: json['is_me'] == true,
    );
  }
}

/// A row of GET /api/leaderboards/instructors.
class InstructorBoardEntry {
  final int rank;
  final String instructorId;
  final String name;
  final String? avatar;
  final String? headline;
  final int score;
  final double? averageRating;
  final int reviewCount;
  final int learners;
  final int courseCompletions;
  final int sessionsDelivered;
  final bool isMe;

  InstructorBoardEntry({
    required this.rank,
    required this.instructorId,
    required this.name,
    this.avatar,
    this.headline,
    required this.score,
    this.averageRating,
    required this.reviewCount,
    required this.learners,
    required this.courseCompletions,
    required this.sessionsDelivered,
    required this.isMe,
  });

  factory InstructorBoardEntry.fromJson(Map<String, dynamic> json) {
    final avatar = json['avatar']?.toString();
    return InstructorBoardEntry(
      rank: _int(json['rank']),
      instructorId: json['instructor_id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      avatar: avatar == null || avatar.isEmpty ? null : avatar,
      headline: json['headline']?.toString(),
      score: _int(json['score']),
      averageRating: _doubleOrNull(json['average_rating']),
      reviewCount: _int(json['review_count']),
      learners: _int(json['learners']),
      courseCompletions: _int(json['course_completions']),
      sessionsDelivered: _int(json['sessions_delivered']),
      isMe: json['is_me'] == true,
    );
  }
}

/// One board as the API sends it: the period, when it starts again and its rows.
class LeaderboardPage<T> {
  final String period;
  final DateTime? resetsAt;
  final int totalRanked;
  final List<T> entries;

  LeaderboardPage({required this.period, this.resetsAt, required this.totalRanked, required this.entries});

  static LeaderboardPage<E> parse<E>(dynamic data, E Function(Map<String, dynamic>) row) {
    final json = _map(data);
    final resets = json['resets_at']?.toString();
    return LeaderboardPage<E>(
      period: json['period']?.toString() ?? 'week',
      resetsAt: resets == null ? null : DateTime.tryParse(resets),
      totalRanked: _int(json['total_ranked']),
      entries: _list(json['entries']).map(row).toList(),
    );
  }
}

/// My place on one learner board. status: ranked | no_xp | verify_email | hidden | excluded | staff.
class LearnerStanding {
  final String period;
  final String status;
  final int xp;
  final int? rank;
  final int totalRanked;
  final int? xpToNextRank;

  LearnerStanding({
    required this.period,
    required this.status,
    required this.xp,
    this.rank,
    required this.totalRanked,
    this.xpToNextRank,
  });

  factory LearnerStanding.fromJson(Map<String, dynamic> json) => LearnerStanding(
        period: json['period']?.toString() ?? '',
        status: json['status']?.toString() ?? 'no_xp',
        xp: _int(json['xp']),
        rank: _intOrNull(json['rank']),
        totalRanked: _int(json['total_ranked']),
        xpToNextRank: _intOrNull(json['xp_to_next_rank']),
      );
}

/// My place on one instructor board, with how the score is made.
/// status: ranked | no_points | not_approved | hidden | excluded.
class InstructorStanding {
  final String period;
  final String status;
  final int score;
  final int? rank;
  final int totalRanked;
  final int? pointsToNextRank;
  final Map<String, dynamic> breakdown;

  InstructorStanding({
    required this.period,
    required this.status,
    required this.score,
    this.rank,
    required this.totalRanked,
    this.pointsToNextRank,
    required this.breakdown,
  });

  int count(String key) => _int(breakdown[key]);
  double get qualityFactor => _doubleOrNull(breakdown['quality_factor']) ?? 1;

  factory InstructorStanding.fromJson(Map<String, dynamic> json) => InstructorStanding(
        period: json['period']?.toString() ?? '',
        status: json['status']?.toString() ?? 'no_points',
        score: _int(json['score']),
        rank: _intOrNull(json['rank']),
        totalRanked: _int(json['total_ranked']),
        pointsToNextRank: _intOrNull(json['points_to_next_rank']),
        breakdown: _map(json['breakdown']),
      );
}

/// GET /api/leaderboards/me.
class MyLeaderboardStanding {
  final List<LearnerStanding> learner;
  final List<InstructorStanding>? instructor;

  MyLeaderboardStanding({required this.learner, this.instructor});

  LearnerStanding? learnerFor(String period) {
    for (final s in learner) {
      if (s.period == period) return s;
    }
    return null;
  }

  InstructorStanding? instructorFor(String period) {
    for (final s in instructor ?? const <InstructorStanding>[]) {
      if (s.period == period) return s;
    }
    return null;
  }

  factory MyLeaderboardStanding.fromJson(Map<String, dynamic> json) => MyLeaderboardStanding(
        learner: _list(json['learner']).map(LearnerStanding.fromJson).toList(),
        instructor: json['instructor'] is List
            ? _list(json['instructor']).map(InstructorStanding.fromJson).toList()
            : null,
      );
}

/// GET and PUT /api/leaderboards/preferences.
class LeaderboardPreferences {
  /// public | anonymous | hidden
  final String learnerVisibility;
  final String effectiveLearnerVisibility;
  final bool minorLimited;
  final bool instructorVisible;
  final bool isInstructor;

  LeaderboardPreferences({
    required this.learnerVisibility,
    required this.effectiveLearnerVisibility,
    required this.minorLimited,
    required this.instructorVisible,
    required this.isInstructor,
  });

  factory LeaderboardPreferences.fromJson(Map<String, dynamic> json) => LeaderboardPreferences(
        learnerVisibility: json['learner_visibility']?.toString() ?? 'public',
        effectiveLearnerVisibility:
            json['effective_learner_visibility']?.toString() ?? json['learner_visibility']?.toString() ?? 'public',
        minorLimited: json['minor_limited'] == true,
        instructorVisible: json['instructor_visible'] != false,
        isInstructor: json['is_instructor'] == true,
      );
}
