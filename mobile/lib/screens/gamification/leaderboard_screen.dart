import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';
import '../../models/gamification_model.dart';
import '../../providers/auth_provider.dart';

/// Learner and instructor leaderboards (docs/LEADERBOARD.md): a tab for each, periods, my own
/// position and how I appear.
class LeaderboardScreen extends StatefulWidget {
  const LeaderboardScreen({super.key});

  @override
  State<LeaderboardScreen> createState() => _LeaderboardScreenState();
}

const _learnerPeriods = ['week', 'month', 'all'];
const _instructorPeriods = ['month', 'quarter', 'all'];

class _LeaderboardScreenState extends State<LeaderboardScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabs = TabController(length: 2, vsync: this)..addListener(_onTab);

  String _learnerPeriod = 'week';
  String _instructorPeriod = 'month';

  LeaderboardPage<LearnerBoardEntry>? _learners;
  LeaderboardPage<InstructorBoardEntry>? _instructors;
  UserGamificationStatsModel? _myStats;
  MyLeaderboardStanding? _standing;
  LeaderboardPreferences? _prefs;
  bool _loading = true;
  bool _failed = false;

  bool get _onLearners => _tabs.index == 0;
  String get _period => _onLearners ? _learnerPeriod : _instructorPeriod;

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  void _onTab() {
    if (_tabs.indexIsChanging) return;
    setState(() {});
    if (!_onLearners && _instructors == null) _loadBoard();
  }

  bool get _signedIn => context.read<AuthProvider>().isAuthenticated;

  Future<void> _loadAll() async {
    await Future.wait([_loadBoard(), _loadMine()]);
  }

  Future<void> _loadBoard() async {
    setState(() {
      _loading = true;
      _failed = false;
    });
    final onLearners = _onLearners;
    final res = await ApiClient.get(
      onLearners ? ApiConstants.learnerBoard(_learnerPeriod) : ApiConstants.instructorBoard(_instructorPeriod),
      requiresAuth: _signedIn,
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (!res.isSuccess) {
        _failed = true;
        return;
      }
      if (onLearners) {
        _learners = LeaderboardPage.parse(res.data, LearnerBoardEntry.fromJson);
      } else {
        _instructors = LeaderboardPage.parse(res.data, InstructorBoardEntry.fromJson);
      }
    });
  }

  Future<void> _loadMine() async {
    if (!_signedIn) return;
    final results = await Future.wait([
      ApiClient.get(ApiConstants.myGamificationStats),
      ApiClient.get(ApiConstants.leaderboardStanding),
      ApiClient.get(ApiConstants.leaderboardPreferences),
    ]);
    if (!mounted) return;
    setState(() {
      if (results[0].isSuccess && results[0].data is Map) {
        _myStats = UserGamificationStatsModel.fromJson(Map<String, dynamic>.from(results[0].data as Map));
      }
      if (results[1].isSuccess && results[1].data is Map) {
        _standing = MyLeaderboardStanding.fromJson(Map<String, dynamic>.from(results[1].data as Map));
      }
      if (results[2].isSuccess && results[2].data is Map) {
        _prefs = LeaderboardPreferences.fromJson(Map<String, dynamic>.from(results[2].data as Map));
      }
    });
  }

  void _pickPeriod(String p) {
    setState(() {
      if (_onLearners) {
        _learnerPeriod = p;
      } else {
        _instructorPeriod = p;
      }
    });
    _loadBoard();
  }

  String _periodLabel(AppLocalizations l10n, String p) {
    switch (p) {
      case 'week':
        return l10n.lbWeek;
      case 'month':
        return l10n.lbMonth;
      case 'quarter':
        return l10n.lbQuarter;
      default:
        return l10n.lbAllTime;
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.lbTitle),
        actions: [
          if (_prefs != null)
            IconButton(
              tooltip: l10n.lbPrivacy,
              icon: const Icon(Icons.visibility_outlined),
              onPressed: _openPrivacy,
            ),
          IconButton(
            tooltip: l10n.refresh,
            icon: const Icon(Icons.refresh_rounded),
            onPressed: _loadAll,
          ),
        ],
        bottom: TabBar(
          controller: _tabs,
          tabs: [Tab(text: l10n.lbLearners), Tab(text: l10n.lbInstructors)],
        ),
      ),
      body: RefreshIndicator(
        onRefresh: _loadAll,
        color: AppColors.primary,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          children: [
            _periodChips(l10n),
            const SizedBox(height: 14),
            if (_onLearners && _myStats != null) ...[
              _buildMyStatsCard(_myStats!),
              const SizedBox(height: 14),
            ],
            if (_onLearners) _learnerStandingCard(l10n) else _instructorStandingCard(l10n),
            _boardHeader(l10n),
            const SizedBox(height: 10),
            ..._boardRows(l10n),
            const SizedBox(height: 18),
            Text(l10n.lbHowItWorks, style: const TextStyle(fontSize: 12, color: AppColors.textMuted, height: 1.4)),
            const SizedBox(height: 24),
          ],
        ),
      ),
    );
  }

  Widget _periodChips(AppLocalizations l10n) {
    final periods = _onLearners ? _learnerPeriods : _instructorPeriods;
    return Wrap(
      spacing: 8,
      children: [
        for (final p in periods)
          ChoiceChip(
            label: Text(_periodLabel(l10n, p)),
            selected: _period == p,
            onSelected: (_) => _pickPeriod(p),
          ),
      ],
    );
  }

  Widget _boardHeader(AppLocalizations l10n) {
    final total = _onLearners ? _learners?.totalRanked : _instructors?.totalRanked;
    final resets = _onLearners ? _learners?.resetsAt : _instructors?.resetsAt;
    final parts = <String>[
      if (total != null) l10n.lbRankedCount.replaceAll('{count}', '$total'),
      if (resets != null)
        l10n.lbResetsOn.replaceAll('{date}', MaterialLocalizations.of(context).formatMediumDate(resets.toLocal())),
    ];
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Text(
        parts.join(' · '),
        style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
      ),
    );
  }

  List<Widget> _boardRows(AppLocalizations l10n) {
    if (_loading && (_onLearners ? _learners == null : _instructors == null)) {
      return const [
        Padding(
          padding: EdgeInsets.all(32),
          child: Center(child: CircularProgressIndicator(color: AppColors.primary)),
        ),
      ];
    }
    if (_failed) return [_emptyState(l10n.lbLoadFailed)];
    if (_onLearners) {
      final entries = _learners?.entries ?? const <LearnerBoardEntry>[];
      if (entries.isEmpty) return [_emptyState(l10n.lbEmptyLearners)];
      return entries.map((e) => _learnerTile(l10n, e)).toList();
    }
    final entries = _instructors?.entries ?? const <InstructorBoardEntry>[];
    if (entries.isEmpty) return [_emptyState(l10n.lbEmptyInstructors)];
    return entries.map((e) => _instructorTile(l10n, e)).toList();
  }

  Widget _emptyState(String text) {
    return Container(
      padding: const EdgeInsets.all(28),
      alignment: Alignment.center,
      child: Column(
        children: [
          const Icon(Icons.emoji_events_outlined, size: 52, color: AppColors.textMuted),
          const SizedBox(height: 10),
          Text(text, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: AppColors.textSecondary)),
        ],
      ),
    );
  }

  // ─── My position ─────────────────────────────────────────────────────────

  String _learnerStatusText(AppLocalizations l10n, LearnerStanding s) {
    switch (s.status) {
      case 'ranked':
        return l10n.lbStatusRanked.replaceAll('{rank}', '${s.rank ?? 0}').replaceAll('{total}', '${s.totalRanked}');
      case 'hidden':
        return l10n.lbStatusHidden.replaceAll('{rank}', '${s.rank ?? 0}');
      case 'verify_email':
        return l10n.lbStatusVerifyEmail;
      case 'excluded':
        return l10n.lbStatusExcluded;
      case 'staff':
        return l10n.lbStatusStaff;
      default:
        return l10n.lbStatusNoXp;
    }
  }

  String _instructorStatusText(AppLocalizations l10n, InstructorStanding s) {
    switch (s.status) {
      case 'ranked':
        return l10n.lbStatusRanked.replaceAll('{rank}', '${s.rank ?? 0}').replaceAll('{total}', '${s.totalRanked}');
      case 'hidden':
        return l10n.lbStatusHidden.replaceAll('{rank}', '${s.rank ?? 0}');
      case 'excluded':
        return l10n.lbStatusExcluded;
      case 'not_approved':
        return l10n.lbStatusNotApproved;
      default:
        return l10n.lbStatusNoPoints;
    }
  }

  Widget _positionCard({
    required String title,
    required int? rank,
    required String valueLabel,
    required int value,
    required String status,
    int? toNext,
    List<Widget> extra = const [],
  }) {
    final l10n = AppLocalizations.of(context);
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.primary.withOpacity(0.35)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: AppColors.textPrimary)),
          const SizedBox(height: 10),
          Row(
            children: [
              _bigNumber(l10n.lbRank, rank == null ? '—' : '#$rank'),
              const SizedBox(width: 28),
              _bigNumber(valueLabel, '$value'),
            ],
          ),
          const SizedBox(height: 8),
          Text(status, style: const TextStyle(fontSize: 13, color: AppColors.textSecondary)),
          if (toNext != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                l10n.lbToNextRank.replaceAll('{points}', '$toNext'),
                style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
              ),
            ),
          ...extra,
        ],
      ),
    );
  }

  Widget _bigNumber(String label, String value) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label.toUpperCase(), style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: AppColors.textMuted)),
        Text(value, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: AppColors.textPrimary)),
      ],
    );
  }

  Widget _learnerStandingCard(AppLocalizations l10n) {
    final s = _standing?.learnerFor(_learnerPeriod);
    if (s == null) return const SizedBox.shrink();
    return _positionCard(
      title: l10n.lbMyPosition,
      rank: s.rank,
      valueLabel: l10n.lbXp,
      value: s.xp,
      status: _learnerStatusText(l10n, s),
      toNext: s.xpToNextRank,
    );
  }

  Widget _instructorStandingCard(AppLocalizations l10n) {
    final s = _standing?.instructorFor(_instructorPeriod);
    if (s == null) return const SizedBox.shrink();
    final breakdown = l10n.lbBreakdown
        .replaceAll('{lessons}', '${s.count('lessons_completed')}')
        .replaceAll('{quizzes}', '${s.count('quiz_first_passes')}')
        .replaceAll('{courses}', '${s.count('course_completions')}')
        .replaceAll('{sessions}', '${s.count('sessions_delivered')}')
        .replaceAll('{answers}', '${s.count('questions_answered')}')
        .replaceAll('{flagged}', '${s.count('flagged_sessions')}');
    return _positionCard(
      title: l10n.lbMyTeaching,
      rank: s.rank,
      valueLabel: l10n.lbScore,
      value: s.score,
      status: _instructorStatusText(l10n, s),
      toNext: s.pointsToNextRank,
      extra: [
        const SizedBox(height: 10),
        Text(breakdown, style: const TextStyle(fontSize: 12, color: AppColors.textSecondary, height: 1.4)),
        const SizedBox(height: 4),
        Text(
          l10n.lbQuality.replaceAll('{factor}', s.qualityFactor.toStringAsFixed(2)),
          style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
        ),
      ],
    );
  }

  // ─── Rows ────────────────────────────────────────────────────────────────

  Color _rankColor(int rank) {
    if (rank == 1) return const Color(0xFFFDE047);
    if (rank == 2) return const Color(0xFF94A3B8);
    if (rank == 3) return const Color(0xFFCD7F32);
    return AppColors.textMuted;
  }

  Widget _rankBadge(int rank) {
    const medals = ['🥇', '🥈', '🥉'];
    final color = _rankColor(rank);
    return Container(
      width: 36,
      height: 36,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: rank <= 3 ? color.withOpacity(0.15) : AppColors.surfaceElevated,
        border: Border.all(color: color, width: rank <= 3 ? 1.5 : 1),
      ),
      child: Text(
        rank >= 1 && rank <= 3 ? medals[rank - 1] : '#$rank',
        style: TextStyle(fontWeight: FontWeight.bold, fontSize: rank <= 3 ? 16 : 12, color: color),
      ),
    );
  }

  Widget _tile({required int rank, required bool isMe, required Widget body, required String value, required String unit}) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: isMe ? AppColors.primary.withOpacity(0.12) : (rank <= 3 ? AppColors.surfaceElevated : AppColors.surface),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: isMe ? AppColors.primary : (rank <= 3 ? _rankColor(rank).withOpacity(0.4) : AppColors.cardBorder),
        ),
      ),
      child: Row(
        children: [
          _rankBadge(rank),
          const SizedBox(width: 12),
          Expanded(child: body),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(value, style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15, color: AppColors.primaryLight)),
              Text(unit, style: const TextStyle(fontSize: 10, color: AppColors.textMuted)),
            ],
          ),
        ],
      ),
    );
  }

  Widget _youChip(AppLocalizations l10n) {
    return Container(
      margin: const EdgeInsets.only(left: 6),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(color: AppColors.primary, borderRadius: BorderRadius.circular(8)),
      child: Text(l10n.lbYou, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.bold, color: Colors.white)),
    );
  }

  Widget _learnerTile(AppLocalizations l10n, LearnerBoardEntry e) {
    final name = e.anonymous || e.name == null ? l10n.lbAnonymous : e.name!;
    final details = [
      l10n.lbLevel.replaceAll('{level}', '${e.level}'),
      if (e.currentStreak > 0) l10n.lbStreakDays.replaceAll('{days}', '${e.currentStreak}'),
    ].join(' · ');
    return _tile(
      rank: e.rank,
      isMe: e.isMe,
      value: '${e.xp}',
      unit: l10n.lbXp,
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Flexible(
                child: Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 14,
                    fontStyle: e.anonymous ? FontStyle.italic : FontStyle.normal,
                    color: AppColors.textPrimary,
                  ),
                ),
              ),
              if (e.isMe) _youChip(l10n),
            ],
          ),
          const SizedBox(height: 2),
          Text(details, style: const TextStyle(fontSize: 11, color: AppColors.textMuted)),
        ],
      ),
    );
  }

  Widget _instructorTile(AppLocalizations l10n, InstructorBoardEntry e) {
    final rating = e.averageRating == null
        ? l10n.lbNoRating
        : l10n.lbRating
            .replaceAll('{rating}', e.averageRating!.toStringAsFixed(1))
            .replaceAll('{count}', '${e.reviewCount}');
    final stats = l10n.lbInstructorStats
        .replaceAll('{learners}', '${e.learners}')
        .replaceAll('{completions}', '${e.courseCompletions}')
        .replaceAll('{sessions}', '${e.sessionsDelivered}');
    final headline = e.headline;
    return _tile(
      rank: e.rank,
      isMe: e.isMe,
      value: '${e.score}',
      unit: l10n.lbPoints,
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Flexible(
                child: Text(
                  e.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: AppColors.textPrimary),
                ),
              ),
              if (e.isMe) _youChip(l10n),
            ],
          ),
          if (headline != null && headline.isNotEmpty)
            Text(headline, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, color: AppColors.textSecondary)),
          const SizedBox(height: 2),
          Text('⭐ $rating', style: const TextStyle(fontSize: 11, color: AppColors.textMuted)),
          Text(stats, style: const TextStyle(fontSize: 11, color: AppColors.textMuted)),
        ],
      ),
    );
  }

  // ─── Privacy ─────────────────────────────────────────────────────────────

  Future<void> _savePrefs(Map<String, dynamic> body) async {
    final l10n = AppLocalizations.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final res = await ApiClient.put(ApiConstants.leaderboardPreferences, body: body);
    if (!mounted) return;
    if (res.isSuccess && res.data is Map) {
      setState(() => _prefs = LeaderboardPreferences.fromJson(Map<String, dynamic>.from(res.data as Map)));
      await _loadAll();
    } else {
      messenger.showSnackBar(SnackBar(content: Text(l10n.lbSaveFailed), backgroundColor: AppColors.error));
    }
  }

  void _openPrivacy() {
    final l10n = AppLocalizations.of(context);
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: AppColors.surface,
      showDragHandle: true,
      builder: (sheetContext) {
        return StatefulBuilder(
          builder: (context, setSheet) {
            final prefs = _prefs;
            if (prefs == null) return const SizedBox.shrink();
            Future<void> choose(Map<String, dynamic> body) async {
              await _savePrefs(body);
              if (sheetContext.mounted) setSheet(() {});
            }

            final options = [
              ('public', l10n.lbVisPublic, l10n.lbVisPublicHint),
              ('anonymous', l10n.lbVisAnonymous, l10n.lbVisAnonymousHint),
              ('hidden', l10n.lbVisHidden, l10n.lbVisHiddenHint),
            ];
            return SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(l10n.lbPrivacy, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
                    const SizedBox(height: 8),
                    for (final o in options)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        enabled: !(o.$1 == 'public' && prefs.minorLimited),
                        selected: prefs.effectiveLearnerVisibility == o.$1,
                        leading: Icon(
                          prefs.effectiveLearnerVisibility == o.$1
                              ? Icons.radio_button_checked
                              : Icons.radio_button_unchecked,
                          color: AppColors.primary,
                        ),
                        title: Text(o.$2),
                        subtitle: Text(o.$3),
                        onTap: () => choose({'learner_visibility': o.$1}),
                      ),
                    if (prefs.minorLimited)
                      Text(l10n.lbMinorNote, style: const TextStyle(fontSize: 12, color: AppColors.textMuted)),
                    if (prefs.isInstructor)
                      SwitchListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(l10n.lbShowOnInstructorBoard),
                        value: prefs.instructorVisible,
                        onChanged: (v) => choose({'instructor_visible': v}),
                      ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  // ─── My XP card (level, streak, badges) ──────────────────────────────────

  Widget _buildMyStatsCard(UserGamificationStatsModel stats) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [Color(0xFF0F172A), Color(0xFF1E293B)],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppColors.primary.withOpacity(0.3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(color: AppColors.accentAmber.withOpacity(0.15), shape: BoxShape.circle),
                child: const Icon(Icons.bolt_rounded, color: AppColors.accentAmber, size: 22),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Level ${stats.level} · ${stats.levelTitle}',
                      style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16, color: AppColors.textPrimary),
                    ),
                    Text('${stats.totalXp} Total XP', style: const TextStyle(fontSize: 12, color: AppColors.textMuted)),
                  ],
                ),
              ),
              if (stats.currentStreak > 0)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: AppColors.accentRose.withOpacity(0.15),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: AppColors.accentRose.withOpacity(0.3)),
                  ),
                  child: Text(
                    '🔥 ${stats.currentStreak}d',
                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12, color: AppColors.accentRose),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 14),
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: LinearProgressIndicator(
              value: stats.levelProgress,
              minHeight: 8,
              backgroundColor: AppColors.surfaceElevated,
              valueColor: const AlwaysStoppedAnimation<Color>(AppColors.primaryLight),
            ),
          ),
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('${stats.totalXp} XP', style: const TextStyle(fontSize: 11, color: AppColors.textMuted)),
              Text(
                stats.nextLevelXp != null ? 'Next Level: ${stats.nextLevelXp} XP' : 'Max Level Reached',
                style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
              ),
            ],
          ),
          if (stats.badges.isNotEmpty) ...[
            const Divider(height: 22),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: stats.badges.map((b) {
                  return Container(
                    margin: const EdgeInsets.only(right: 8),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    decoration: BoxDecoration(
                      color: b.earned ? AppColors.surfaceElevated : AppColors.surfaceElevated.withOpacity(0.3),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: b.earned ? AppColors.accentAmber.withOpacity(0.4) : AppColors.cardBorder),
                    ),
                    child: Text(
                      '${b.icon} ${b.label}',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: b.earned ? FontWeight.bold : FontWeight.normal,
                        color: b.earned ? AppColors.textPrimary : AppColors.textMuted,
                      ),
                    ),
                  );
                }).toList(),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
