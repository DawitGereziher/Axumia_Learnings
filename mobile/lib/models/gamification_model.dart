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
