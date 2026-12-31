import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:youtube_player_flutter/youtube_player_flutter.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../core/utils/media_utils.dart';
import '../../models/course_model.dart';
import 'lesson_notes.dart';
import 'lesson_qa.dart';
import 'package_player_screen.dart';
import 'quiz_sheet.dart';
import '../../l10n/app_localizations.dart';

/// The classroom. A buyer sees their progress, plays each lesson from the address the server
/// signs for it, and reports watch time; anyone else may open the free-preview lessons only.
class LessonPlayerScreen extends StatefulWidget {
  final CourseModel course;

  /// The lesson to open; null opens the first one that is not done yet.
  final LessonModel? currentLesson;

  const LessonPlayerScreen({
    super.key,
    required this.course,
    this.currentLesson,
  });

  @override
  State<LessonPlayerScreen> createState() => _LessonPlayerScreenState();
}

/// What the server gave to play or open a lesson.
class _LessonMedia {
  final String? url;
  final String contentType;
  final String? error;

  /// Still picture shown before a transcoded video starts (signed link), if any.
  final String? poster;

  const _LessonMedia({this.url, required this.contentType, this.error, this.poster});
}

class _LessonPlayerScreenState extends State<LessonPlayerScreen> with TickerProviderStateMixin {
  late List<CourseSectionModel> _sections;
  LessonModel? _activeLesson;
  String? _purchaseId;

  /// The course's instructor or an admin: lessons open, but no progress is sent or shown.
  bool _staffPreview = false;
  bool _loadingProgress = true;
  bool _courseCompleted = false;

  /// The server's completion share (completionPct), over the lessons this learner must do.
  int _completionPct = 0;
  final Set<String> _completedLessonIds = {};
  final Set<String> _lockedLessonIds = {};

  /// Seconds watched per lesson as the server last reported them (progressMap watchedS).
  final Map<String, int> _serverWatched = {};

  // Media for the active lesson
  _LessonMedia? _media;
  bool _loadingMedia = false;
  int _mediaRequest = 0;
  YoutubePlayerController? _youtubeController;
  StreamSubscription<YoutubePlayerValue>? _playerSub;

  // Watch-time reporting
  Timer? _heartbeatTimer;
  final Map<String, int> _maxWatched = {};
  DateTime? _lastReportAt;

  bool _isMarkingComplete = false;

  // Auto-advance
  Timer? _autoAdvanceTimer;
  int _autoAdvanceSeconds = 5;
  bool _showAutoAdvanceOverlay = false;

  // Certificate state
  bool _isClaimingCertificate = false;
  Map<String, dynamic>? _claimedCertificate;
  bool _certificatePrompted = false;

  late TabController _tabController;
  // Curriculum (or the lesson's text), resources, notes, Q&A, and the quiz when the lesson has one
  int _tabCount = 4;

  /// Playback speed of uploaded video and audio, remembered on the phone (part 18).
  double _speed = 1;
  static const _speeds = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0];
  static const _speedKey = 'lesson_playback_speed';

  bool get _isOwner => _purchaseId != null || _staffPreview;

  /// Progress is recorded only against a purchase; a staff preview records nothing.
  bool get _tracksProgress => _purchaseId != null;

  List<LessonModel> get _allLessons => [for (final s in _sections) ...s.lessons];

  @override
  void initState() {
    super.initState();
    _sections = widget.course.sections;
    _tabController = TabController(length: _tabCount, vsync: this);
    for (final l in _allLessons) {
      if (l.isCompleted) _completedLessonIds.add(l.id);
    }
    _loadProgress(initial: true);
    _loadSpeed();
  }

  Future<void> _loadSpeed() async {
    try {
      final saved = (await SharedPreferences.getInstance()).getDouble(_speedKey);
      if (saved != null && _speeds.contains(saved) && mounted) setState(() => _speed = saved);
    } catch (_) {
      // Preferences unavailable; keep normal speed
    }
  }

  Future<void> _setSpeed(double value) async {
    setState(() => _speed = value);
    try {
      await (await SharedPreferences.getInstance()).setDouble(_speedKey, value);
    } catch (_) {}
  }

  @override
  void dispose() {
    _heartbeatTimer?.cancel();
    _autoAdvanceTimer?.cancel();
    _playerSub?.cancel();
    _youtubeController?.close();
    _tabController.dispose();
    super.dispose();
  }

  // ── Progress ──────────────────────────────────────────────────────────────

  /// Reads GET /api/courses/:id/progress. Null means the course is not owned (preview mode).
  Future<void> _loadProgress({bool initial = false}) async {
    final res = await ApiClient.get(ApiConstants.courseProgress(widget.course.id));
    if (!mounted) return;
    CourseProgressModel? progress;
    if (res.isSuccess && res.data is Map) {
      progress = CourseProgressModel.fromJson(Map<String, dynamic>.from(res.data as Map));
    }
    final wasCompleted = _courseCompleted;
    setState(() {
      _loadingProgress = false;
      if (progress != null && progress.owned) {
        _purchaseId = progress.purchaseId.isNotEmpty ? progress.purchaseId : null;
        _staffPreview = progress.staffPreview;
        if (progress.sections.isNotEmpty) _sections = progress.sections;
        _completedLessonIds
          ..clear()
          ..addAll(progress.completedLessonIds);
        _lockedLessonIds
          ..clear()
          ..addAll(progress.lockedLessonIds);
        _courseCompleted = progress.courseCompleted;
        _completionPct = progress.completionPct;
        _serverWatched
          ..clear()
          ..addAll(progress.watchedSeconds);
      }
    });

    if (initial) {
      final start = _pickStartLesson();
      if (start != null) _openLesson(start);
    } else if (_activeLesson != null) {
      // Keep the active lesson in step with the newer curriculum (locks, quiz).
      final fresh = _allLessons.where((l) => l.id == _activeLesson!.id);
      if (fresh.isNotEmpty) {
        setState(() => _activeLesson = fresh.first);
        _syncTabs();
      }
    }

    if (_isOwner &&
        _courseCompleted &&
        !wasCompleted &&
        !initial &&
        !_certificatePrompted &&
        _claimedCertificate == null) {
      _certificatePrompted = true;
      _showCompletionCertificateModal();
    }
  }

  /// The lesson asked for, or for an owner the first lesson that is neither done nor locked.
  LessonModel? _pickStartLesson() {
    final lessons = _allLessons;
    if (lessons.isEmpty) return null;
    final wanted = widget.currentLesson;
    if (wanted != null) {
      final match = lessons.where((l) => l.id == wanted.id);
      if (match.isNotEmpty && _canOpen(match.first)) return match.first;
    }
    if (!_isOwner) {
      final previews = lessons.where((l) => l.isPreview);
      return previews.isNotEmpty ? previews.first : null;
    }
    return CourseProgressModel.resumeLesson(
      lessons,
      completedIds: _completedLessonIds,
      lockedIds: _lockedLessonIds,
    );
  }

  /// Where to start playing [lesson]: where the learner stopped, unless it is finished.
  int _resumeSecondsFor(LessonModel lesson) {
    if (!_isOwner) return 0;
    final watched = math.max(_serverWatched[lesson.id] ?? 0, _maxWatched[lesson.id] ?? 0);
    return CourseProgressModel.resumePosition(
      watchedSeconds: watched,
      completed: _completedLessonIds.contains(lesson.id),
      durationSeconds: lesson.durationSeconds,
    );
  }

  bool _isLocked(LessonModel lesson) => _lockedLessonIds.contains(lesson.id) || lesson.isLocked;

  bool _canOpen(LessonModel lesson) => _isOwner ? !_isLocked(lesson) : lesson.isPreview;

  // ── Lesson switching and media ─────────────────────────────────────────────

  void _onLessonTap(LessonModel lesson) {
    final l10n = AppLocalizations.of(context);
    if (!_canOpen(lesson)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(_isOwner ? l10n.lessonLockedHelp : l10n.buyToOpenLesson)),
      );
      return;
    }
    if (_activeLesson?.id == lesson.id) return;
    _openLesson(lesson);
  }

  void _openLesson(LessonModel lesson) {
    _autoAdvanceTimer?.cancel();
    _heartbeatTimer?.cancel();
    _lastReportAt = null;
    _mediaRequest++;
    setState(() {
      _activeLesson = lesson;
      _showAutoAdvanceOverlay = false;
      _autoAdvanceSeconds = 5;
      _media = null;
      _loadingMedia = false;
    });
    _syncTabs();
    _youtubeController?.pauseVideo();
    // Packages open in their own screen, quizzes in the quiz tab and readings show their text.
    if (lesson.isPackage || lesson.contentType == 'quiz' || lesson.isReading) return;
    _loadMedia(lesson);
  }

  /// The quiz tab shows only when the active lesson has a quiz.
  void _syncTabs() {
    final wanted = (_activeLesson?.hasQuiz ?? false) ? 5 : 4;
    if (wanted == _tabCount) return;
    final old = _tabController;
    final index = math.min(old.index, wanted - 1);
    setState(() {
      _tabCount = wanted;
      _tabController = TabController(length: wanted, vsync: this, initialIndex: index);
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => old.dispose());
  }

  Future<void> _loadMedia(LessonModel lesson) async {
    final request = ++_mediaRequest;
    setState(() => _loadingMedia = true);
    final res = await ApiClient.get(ApiConstants.lessonVideoUrl(lesson.id));
    if (!mounted || request != _mediaRequest) return;
    _LessonMedia media;
    if (res.isSuccess && res.data is Map) {
      final data = res.data as Map;
      // A transcoded video comes as an HLS playlist path on the API; the phone's
      // web view plays HLS itself (checklist part 17).
      var url = data['url']?.toString();
      if (url != null && data['format'] == 'hls' && url.startsWith('/')) {
        url = '${ApiConstants.baseUrl}$url';
      }
      media = _LessonMedia(
        url: url,
        contentType: data['content_type']?.toString() ?? lesson.contentType,
        poster: data['poster'] is String ? data['poster'] as String : null,
      );
    } else {
      media = _LessonMedia(contentType: lesson.contentType, error: res.errorMessage);
    }
    setState(() {
      _media = media;
      _loadingMedia = false;
    });

    final videoId = media.contentType == 'youtube' ? extractYoutubeVideoId(media.url) : null;
    if (videoId != null) _startYoutube(videoId, _resumeSecondsFor(lesson));
  }

  void _startYoutube(String videoId, int startAt) {
    final startSeconds = startAt > 0 ? startAt.toDouble() : null;
    if (_youtubeController == null) {
      _youtubeController = YoutubePlayerController.fromVideoId(
        videoId: videoId,
        autoPlay: true,
        startSeconds: startSeconds,
        params: const YoutubePlayerParams(
          showControls: true,
          showFullscreenButton: true,
          mute: false,
        ),
      );
      _playerSub = _youtubeController!.stream.listen(_onPlayerStateChange);
      setState(() {});
    } else {
      _youtubeController!.loadVideoById(videoId: videoId, startSeconds: startSeconds);
    }
    _heartbeatTimer?.cancel();
    _heartbeatTimer = Timer.periodic(const Duration(seconds: 15), (_) => _reportYoutubePosition());
  }

  void _onPlayerStateChange(YoutubePlayerValue value) {
    if (!mounted || _media?.contentType != 'youtube') return;
    if (value.playerState == PlayerState.ended) {
      _reportYoutubePosition(atEnd: true);
      _onMediaEnded();
    }
  }

  Future<void> _reportYoutubePosition({bool atEnd = false}) async {
    final controller = _youtubeController;
    if (!mounted || controller == null || _media?.contentType != 'youtube') return;
    try {
      final total = (await controller.duration).floor();
      final current = atEnd ? total : (await controller.currentTime).floor();
      await _reportProgress(current, total, force: atEnd);
    } catch (_) {}
  }

  /// Sends watch time for the active lesson (owners only, for lessons that complete by watching).
  /// The server counts only what real time since the last report can explain.
  Future<void> _reportProgress(int current, int total, {bool force = false}) async {
    final lesson = _activeLesson;
    final purchaseId = _purchaseId;
    if (lesson == null || purchaseId == null || !lesson.requiresProgress || total <= 0) return;
    final now = DateTime.now();
    if (!force && _lastReportAt != null && now.difference(_lastReportAt!) < const Duration(seconds: 15)) {
      return;
    }
    _lastReportAt = now;
    final watched = math.max(_maxWatched[lesson.id] ?? 0, math.min(current, total));
    _maxWatched[lesson.id] = watched;
    final res = await ApiClient.post(
      ApiConstants.lessonProgress(lesson.id),
      body: {'purchaseId': purchaseId, 'watchedSeconds': watched, 'totalSeconds': total},
    );
    if (!mounted) return;
    final completed = res.isSuccess && res.data is Map && (res.data as Map)['completed'] == true;
    if (completed && !_completedLessonIds.contains(lesson.id)) {
      await _loadProgress();
    }
  }

  void _onMediaEnded() {
    final nextLesson = _getNextLesson();
    if (nextLesson == null || !mounted || !_canOpen(nextLesson)) return;
    setState(() {
      _showAutoAdvanceOverlay = true;
      _autoAdvanceSeconds = 5;
    });
    _autoAdvanceTimer?.cancel();
    _autoAdvanceTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_autoAdvanceSeconds <= 1) {
        timer.cancel();
        _playNextLesson();
      } else {
        setState(() => _autoAdvanceSeconds--);
      }
    });
  }

  LessonModel? _getPreviousLesson() {
    final all = _allLessons;
    final i = all.indexWhere((l) => l.id == _activeLesson?.id);
    return i > 0 ? all[i - 1] : null;
  }

  LessonModel? _getNextLesson() {
    final all = _allLessons;
    final i = all.indexWhere((l) => l.id == _activeLesson?.id);
    return i != -1 && i + 1 < all.length ? all[i + 1] : null;
  }

  void _playNextLesson() {
    _autoAdvanceTimer?.cancel();
    final next = _getNextLesson();
    if (next != null && _canOpen(next)) {
      _openLesson(next);
    } else {
      setState(() => _showAutoAdvanceOverlay = false);
    }
  }

  void _cancelAutoAdvance() {
    _autoAdvanceTimer?.cancel();
    setState(() => _showAutoAdvanceOverlay = false);
  }

  Future<void> _openExternally(String? url) async {
    final l10n = AppLocalizations.of(context);
    final uri = url == null ? null : Uri.tryParse(url);
    final ok = uri != null && await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.couldNotOpenLink), backgroundColor: AppColors.error),
      );
    }
  }

  /// Opens a SCORM or cmi5 lesson. The package reports its own progress, so completion is
  /// re-read from the server when the learner comes back.
  Future<void> _openPackage() async {
    final lesson = _activeLesson;
    if (lesson == null) return;
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => PackagePlayerScreen(lessonId: lesson.id, title: lesson.title),
      ),
    );
    if (mounted) await _loadProgress();
  }

  /// Marks a lesson that does not complete by watching (reading, PDF, link) done or not done.
  Future<void> _toggleCompletion() async {
    final lesson = _activeLesson;
    final purchaseId = _purchaseId;
    if (lesson == null || purchaseId == null) return;
    setState(() => _isMarkingComplete = true);
    final res = await ApiClient.post(
      ApiConstants.toggleLessonComplete(lesson.id),
      body: {'purchaseId': purchaseId},
    );
    if (!mounted) return;
    setState(() => _isMarkingComplete = false);
    if (!res.isSuccess) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(res.errorMessage ?? AppLocalizations.of(context).genericError),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }
    await _loadProgress();
  }

  Future<void> _downloadMaterial(LessonMaterialModel material) async {
    final res = await ApiClient.get(ApiConstants.materialDownload(material.id));
    if (res.isSuccess && res.data is Map && res.data['url'] != null) {
      final url = Uri.parse(res.data['url'].toString());
      if (await launchUrl(url, mode: LaunchMode.externalApplication)) return;
    }
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(res.isSuccess
              ? 'Could not open resource link.'
              : (res.errorMessage ?? 'Could not open resource link.')),
          backgroundColor: AppColors.error,
        ),
      );
    }
  }

  // ── Certificate ────────────────────────────────────────────────────────────

  Future<void> _claimCertificate() async {
    setState(() => _isClaimingCertificate = true);
    final res = await ApiClient.post(ApiConstants.claimCertificate(widget.course.id));
    if (!mounted) return;
    setState(() {
      _isClaimingCertificate = false;
      if (res.isSuccess && res.data is Map) {
        _claimedCertificate = Map<String, dynamic>.from(res.data as Map);
      }
    });
    if (_claimedCertificate != null) {
      Navigator.of(context).pop(); // Dismiss prompt modal
      _showVerifiedCertificateDialog(_claimedCertificate!);
    } else if (!res.isSuccess) {
      // For example: a lesson is unfinished or a required quiz is not passed yet
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(res.errorMessage ?? 'The certificate is not available yet')),
      );
    }
  }

  void _showCompletionCertificateModal() {
    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 72,
              height: 72,
              decoration: BoxDecoration(
                color: AppColors.accentGreen.withOpacity(0.15),
                shape: BoxShape.circle,
                border: Border.all(color: AppColors.accentGreen.withOpacity(0.4)),
              ),
              child: const Icon(Icons.emoji_events_rounded, color: AppColors.accentGreen, size: 40),
            ),
            const SizedBox(height: 18),
            const Text(
              'Curriculum 100% Complete! 🎓',
              textAlign: TextAlign.center,
              style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18, color: AppColors.textPrimary),
            ),
            const SizedBox(height: 8),
            Text(
              'Congratulations! You have completed all lessons in ${widget.course.title}. Claim your verifiable completion certificate now.',
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 13, color: AppColors.textMuted, height: 1.4),
            ),
            const SizedBox(height: 24),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                onPressed: _isClaimingCertificate ? null : _claimCertificate,
                icon: _isClaimingCertificate
                    ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                    : const Icon(Icons.workspace_premium_rounded, size: 18),
                label: const Text('Claim Official Certificate'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.accentGreen,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
              ),
            ),
            const SizedBox(height: 8),
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Close', style: TextStyle(color: AppColors.textMuted)),
            ),
          ],
        ),
      ),
    );
  }

  void _showVerifiedCertificateDialog(Map<String, dynamic> cert) {
    final certNumber = cert['certificate_number']?.toString() ?? 'AX-VERIFIED';
    final issued = cert['issued_at'] ?? cert['issue_date'];
    final issueDate = issued != null ? issued.toString().split('T')[0] : 'Today';

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: const BorderSide(color: AppColors.accentGreen)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.verified_user_rounded, color: AppColors.accentGreen, size: 48),
            const SizedBox(height: 12),
            const Text(
              'Certificate Verified',
              style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18, color: AppColors.textPrimary),
            ),
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.surfaceElevated,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: AppColors.cardBorder),
              ),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Certificate #', style: TextStyle(color: AppColors.textMuted, fontSize: 11)),
                      Text(certNumber, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12, color: AppColors.primaryLight)),
                    ],
                  ),
                  const Divider(height: 12, color: AppColors.cardBorder),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Issued Date', style: TextStyle(color: AppColors.textMuted, fontSize: 11)),
                      Text(issueDate, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12, color: AppColors.textSecondary)),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 18),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                onPressed: () => Navigator.pop(ctx),
                style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary),
                child: const Text('Done'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  // ── Build ──────────────────────────────────────────────────────────────────

  Widget _centerMessage(IconData icon, String text, {Widget? action}) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 44, color: AppColors.textMuted),
            const SizedBox(height: 8),
            Text(text, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.textMuted, fontSize: 13)),
            if (action != null) ...[const SizedBox(height: 12), action],
          ],
        ),
      ),
    );
  }

  /// The top area: a player, a reading, or a button that opens the lesson's file or link.
  Widget _buildViewport(AppLocalizations l10n, LessonModel lesson) {
    if (lesson.isPackage) {
      return _centerMessage(
        Icons.extension_outlined,
        lesson.title,
        action: ElevatedButton.icon(
          onPressed: _openPackage,
          icon: const Icon(Icons.play_arrow_rounded),
          label: const Text('Start lesson'),
        ),
      );
    }
    if (lesson.contentType == 'quiz') {
      return _centerMessage(Icons.quiz_outlined, l10n.quizLessonHelp);
    }
    if (lesson.isReading) {
      return _centerMessage(Icons.article_outlined, l10n.readingLesson);
    }
    if (_loadingMedia) {
      return const Center(child: CircularProgressIndicator(color: AppColors.primary));
    }
    final media = _media;
    if (media == null || media.error != null || media.url == null || media.url!.isEmpty) {
      return _centerMessage(
        Icons.error_outline_rounded,
        media?.error ?? l10n.lessonMediaMissing,
        action: OutlinedButton(onPressed: () => _loadMedia(lesson), child: Text(l10n.refresh)),
      );
    }
    final url = media.url!;
    switch (media.contentType) {
      case 'youtube':
        if (_youtubeController != null && extractYoutubeVideoId(url) != null) {
          return YoutubePlayer(controller: _youtubeController!);
        }
        return _centerMessage(
          Icons.ondemand_video_rounded,
          lesson.title,
          action: ElevatedButton(onPressed: () => _openExternally(url), child: Text(l10n.openLesson)),
        );
      case 'video':
      case 'audio':
        return _WebMediaPlayer(
          key: ValueKey(url),
          url: url,
          poster: media.poster,
          speed: _speed,
          audio: media.contentType == 'audio',
          startAt: _resumeSecondsFor(lesson),
          onProgress: (current, total) => _reportProgress(current, total),
          onEnded: (total) {
            _reportProgress(total, total, force: true);
            _onMediaEnded();
          },
        );
      case 'embedded':
        return _WebMediaPlayer(key: ValueKey(url), url: url, embedHtml: url);
      default:
        // PDF, document, link and anything else open in the phone's own app.
        final isFile = media.contentType == 'pdf' || media.contentType == 'document';
        return _centerMessage(
          isFile ? Icons.picture_as_pdf_outlined : Icons.open_in_new_rounded,
          lesson.title,
          action: ElevatedButton.icon(
            onPressed: () => _openExternally(url),
            icon: const Icon(Icons.open_in_new_rounded, size: 18),
            label: Text(l10n.openLesson),
          ),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final completionPct = _completionPct.clamp(0, 100).toInt();
    final appBar = AppBar(
      title: Text(widget.course.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15)),
      actions: [
        if (_tracksProgress)
          Padding(
            padding: const EdgeInsets.only(right: 14),
            child: Center(
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: completionPct >= 100 ? AppColors.accentGreen.withOpacity(0.15) : AppColors.surfaceElevated,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: completionPct >= 100 ? AppColors.accentGreen : AppColors.cardBorder),
                ),
                child: Text(
                  '$completionPct% Complete',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: completionPct >= 100 ? AppColors.accentGreen : AppColors.primaryLight,
                  ),
                ),
              ),
            ),
          ),
      ],
    );

    if (_loadingProgress) {
      return Scaffold(appBar: appBar, body: const Center(child: CircularProgressIndicator(color: AppColors.primary)));
    }

    final lesson = _activeLesson;
    // L-03: a course without lessons shows that, not a made-up lesson.
    if (_allLessons.isEmpty || lesson == null) {
      return Scaffold(
        appBar: appBar,
        body: _centerMessage(
          Icons.menu_book_outlined,
          _allLessons.isEmpty ? l10n.courseHasNoLessons : l10n.noPreviewLessons,
        ),
      );
    }

    final isCompleted = _completedLessonIds.contains(lesson.id);

    return Scaffold(
      appBar: appBar,
      body: Column(
        children: [
          // ── Player / lesson viewport ──────────────────────────────────────────
          AspectRatio(
            aspectRatio: 16 / 9,
            child: Container(
              color: Colors.black,
              child: Stack(
                children: [
                  Positioned.fill(child: _buildViewport(l10n, lesson)),
                  if (_showAutoAdvanceOverlay)
                    Positioned.fill(
                      child: Container(
                        color: Colors.black.withOpacity(0.85),
                        padding: const EdgeInsets.all(20),
                        child: Center(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Text(
                                'Up Next in ${_autoAdvanceSeconds}s...',
                                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 16),
                              ),
                              const SizedBox(height: 12),
                              Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  OutlinedButton(
                                    onPressed: _cancelAutoAdvance,
                                    style: OutlinedButton.styleFrom(
                                      foregroundColor: Colors.white70,
                                      side: const BorderSide(color: Colors.white30),
                                    ),
                                    child: const Text('Cancel'),
                                  ),
                                  const SizedBox(width: 12),
                                  ElevatedButton.icon(
                                    onPressed: _playNextLesson,
                                    icon: const Icon(Icons.play_arrow_rounded, size: 16),
                                    label: const Text('Play Next'),
                                    style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),

          // ── Active lesson bar ─────────────────────────────────────────────────
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: const BoxDecoration(
              color: AppColors.surface,
              border: Border(bottom: BorderSide(color: AppColors.cardBorder)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        lesson.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: AppColors.textPrimary),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        !_isOwner
                            ? l10n.previewLesson
                            : lesson.durationMinutes > 0
                                ? '${lesson.durationMinutes} min'
                                : lesson.contentType,
                        style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
                      ),
                    ],
                  ),
                ),
                ..._lessonBarControls(l10n, lesson),
                if (_tracksProgress && lesson.completesByHand)
                  OutlinedButton.icon(
                    onPressed: _isMarkingComplete ? null : _toggleCompletion,
                    icon: _isMarkingComplete
                        ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                        : Icon(
                            isCompleted ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
                            size: 16,
                            color: isCompleted ? AppColors.accentGreen : AppColors.textMuted,
                          ),
                    label: Text(
                      isCompleted ? l10n.lessonDone : l10n.markDone,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: isCompleted ? AppColors.accentGreen : AppColors.textSecondary,
                      ),
                    ),
                    style: OutlinedButton.styleFrom(
                      side: BorderSide(color: isCompleted ? AppColors.accentGreen.withOpacity(0.5) : AppColors.cardBorder),
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    ),
                  )
                else if (_tracksProgress)
                  Tooltip(
                    message: isCompleted ? l10n.lessonDone : l10n.completesByWatching,
                    child: Icon(
                      isCompleted ? Icons.check_circle_rounded : Icons.timelapse_rounded,
                      color: isCompleted ? AppColors.accentGreen : AppColors.textMuted,
                      size: 20,
                    ),
                  ),
              ],
            ),
          ),

          // ── Tabs ──────────────────────────────────────────────────────────────
          TabBar(
            controller: _tabController,
            // Four tabs with counts don't fit a narrow phone side by side
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            indicatorColor: AppColors.primaryLight,
            labelColor: AppColors.primaryLight,
            unselectedLabelColor: AppColors.textMuted,
            labelStyle: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
            tabs: [
              Tab(
                text: lesson.isReading
                    ? l10n.lessonText
                    : l10n.curriculumCount.replaceAll('{count}', '${_allLessons.length}'),
              ),
              Tab(text: l10n.resourcesCount.replaceAll('{count}', '${lesson.materials.length}')),
              Tab(text: l10n.lessonNotes),
              Tab(text: l10n.qaTab),
              if (_tabCount == 5) Tab(text: l10n.quiz),
            ],
          ),
          Expanded(
            child: TabBarView(
              controller: _tabController,
              children: [
                lesson.isReading ? _buildReading(lesson) : _buildCurriculum(),
                _buildResources(lesson),
                LessonNotes(
                  key: ValueKey('notes-${lesson.id}'),
                  lessonId: lesson.id,
                  enabled: _isOwner || lesson.isPreview,
                ),
                LessonQa(
                  key: ValueKey('qa-${lesson.id}'),
                  lessonId: lesson.id,
                  enabled: _isOwner,
                ),
                if (_tabCount == 5)
                  _isOwner
                      ? QuizSheet(
                          key: ValueKey(lesson.id),
                          lessonId: lesson.id,
                          onQuizPassed: () => _loadProgress(),
                        )
                      : _centerMessage(Icons.lock_outline_rounded, l10n.buyToOpenLesson),
              ],
            ),
          ),
        ],
      ),
    );
  }

  /// Speed for uploaded video and audio, and previous and next lesson (part 18).
  List<Widget> _lessonBarControls(AppLocalizations l10n, LessonModel lesson) {
    final previous = _getPreviousLesson();
    final next = _getNextLesson();
    final playable = _media?.contentType == 'video' || _media?.contentType == 'audio';
    return [
      if (playable)
        PopupMenuButton<double>(
          tooltip: l10n.playbackSpeed,
          initialValue: _speed,
          onSelected: _setSpeed,
          itemBuilder: (_) => [
            for (final s in _speeds) PopupMenuItem(value: s, child: Text('${_speedLabel(s)}×')),
          ],
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
            child: Text(
              '${_speedLabel(_speed)}×',
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.textSecondary),
            ),
          ),
        ),
      IconButton(
        tooltip: l10n.previousLesson,
        visualDensity: VisualDensity.compact,
        icon: const Icon(Icons.skip_previous_rounded),
        color: AppColors.textSecondary,
        onPressed: previous != null && _canOpen(previous) ? () => _openLesson(previous) : null,
      ),
      IconButton(
        tooltip: l10n.nextLesson,
        visualDensity: VisualDensity.compact,
        icon: const Icon(Icons.skip_next_rounded),
        color: AppColors.textSecondary,
        onPressed: next != null && _canOpen(next) ? () => _openLesson(next) : null,
      ),
    ];
  }

  static String _speedLabel(double s) => s == s.roundToDouble() ? s.toStringAsFixed(0) : '$s';

  Widget _buildReading(LessonModel lesson) {
    final text = plainTextFromHtml(lesson.description);
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          text.isEmpty ? AppLocalizations.of(context).lessonMediaMissing : text,
          style: const TextStyle(color: AppColors.textSecondary, height: 1.6, fontSize: 15),
        ),
        const SizedBox(height: 24),
        OutlinedButton.icon(
          onPressed: _openCurriculumSheet,
          icon: const Icon(Icons.list_rounded, size: 18),
          label: Text('Curriculum (${_allLessons.length})'),
        ),
      ],
    );
  }

  void _openCurriculumSheet() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      builder: (ctx) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.7,
        builder: (ctx, controller) => _buildCurriculum(
          controller: controller,
          onPicked: () => Navigator.of(ctx).pop(),
        ),
      ),
    );
  }

  Widget _buildCurriculum({ScrollController? controller, VoidCallback? onPicked}) {
    return ListView.builder(
      controller: controller,
      itemCount: _sections.length,
      itemBuilder: (context, sIdx) {
        final section = _sections[sIdx];
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              color: AppColors.surfaceElevated.withOpacity(0.5),
              child: Text(
                'SECTION ${sIdx + 1}: ${section.title.toUpperCase()}',
                style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.textMuted, letterSpacing: 0.5),
              ),
            ),
            ...section.lessons.map((l) {
              final isSelected = l.id == _activeLesson?.id;
              final isDone = _completedLessonIds.contains(l.id);
              final openable = _canOpen(l);
              final IconData icon = isDone
                  ? Icons.check_circle_rounded
                  : !openable
                      ? Icons.lock_outline_rounded
                      : isSelected
                          ? Icons.play_arrow_rounded
                          : Icons.play_circle_outline_rounded;
              return ListTile(
                selected: isSelected,
                selectedTileColor: AppColors.primary.withOpacity(0.12),
                leading: Icon(
                  icon,
                  color: isDone
                      ? AppColors.accentGreen
                      : isSelected
                          ? AppColors.primaryLight
                          : AppColors.textMuted,
                  size: 20,
                ),
                title: Text(
                  l.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: isSelected ? FontWeight.w700 : FontWeight.normal,
                    color: !openable
                        ? AppColors.textMuted
                        : isSelected
                            ? AppColors.primaryLight
                            : AppColors.textSecondary,
                  ),
                ),
                subtitle: !_isOwner && l.isPreview
                    ? Text(
                        AppLocalizations.of(context).previewLesson,
                        style: const TextStyle(fontSize: 11, color: AppColors.accentGreen),
                      )
                    : null,
                trailing: l.durationMinutes > 0
                    ? Text('${l.durationMinutes}m', style: const TextStyle(fontSize: 11, color: AppColors.textMuted))
                    : null,
                onTap: () {
                  onPicked?.call();
                  _onLessonTap(l);
                },
              );
            }),
          ],
        );
      },
    );
  }

  Widget _buildResources(LessonModel lesson) {
    if (lesson.materials.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(32),
          child: Text(
            'No downloadable materials for this lesson.',
            style: TextStyle(color: AppColors.textMuted, fontSize: 13),
          ),
        ),
      );
    }
    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: lesson.materials.length,
      itemBuilder: (context, idx) {
        final material = lesson.materials[idx];
        return Container(
          margin: const EdgeInsets.only(bottom: 10),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.cardBorder),
          ),
          child: ListTile(
            leading: const Icon(Icons.description_rounded, color: AppColors.primaryLight, size: 24),
            title: Text(material.title, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
            subtitle: material.fileType != null
                ? Text(material.fileType!.toUpperCase(), style: const TextStyle(fontSize: 11, color: AppColors.textMuted))
                : null,
            trailing: IconButton(
              tooltip: AppLocalizations.of(context).download,
              icon: const Icon(Icons.download_rounded, color: AppColors.accentGreen),
              onPressed: () => _downloadMaterial(material),
            ),
          ),
        );
      },
    );
  }
}

/// Plays an uploaded video or audio file in an HTML5 player and reports the position, or shows
/// an instructor's embed code. The signed address comes from the server for each lesson.
class _WebMediaPlayer extends StatefulWidget {
  final String url;
  final String? poster;
  final double speed;
  final bool audio;

  /// Seconds to start from, to resume where the learner stopped; 0 starts at the beginning.
  final int startAt;

  /// When set, this HTML is shown as is (an embedded lesson) and nothing is reported.
  final String? embedHtml;
  final void Function(int current, int total)? onProgress;
  final void Function(int total)? onEnded;

  const _WebMediaPlayer({
    super.key,
    required this.url,
    this.poster,
    this.speed = 1,
    this.audio = false,
    this.startAt = 0,
    this.embedHtml,
    this.onProgress,
    this.onEnded,
  });

  @override
  State<_WebMediaPlayer> createState() => _WebMediaPlayerState();
}

class _WebMediaPlayerState extends State<_WebMediaPlayer> {
  late final WebViewController _controller;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.black)
      ..addJavaScriptChannel('Progress', onMessageReceived: _onMessage)
      ..loadHtmlString(_html());
  }

  /// Messages are "tick,<current>,<total>" or "ended,<current>,<total>" in seconds.
  void _onMessage(JavaScriptMessage message) {
    final parts = message.message.split(',');
    if (parts.length < 3) return;
    final current = int.tryParse(parts[1]) ?? 0;
    final total = int.tryParse(parts[2]) ?? 0;
    if (parts[0] == 'ended') {
      widget.onEnded?.call(total);
    } else {
      widget.onProgress?.call(current, total);
    }
  }

  String _html() {
    const head = '<!DOCTYPE html><html><head>'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<style>html,body{margin:0;padding:0;background:#000;height:100%;color:#fff}'
        'video,iframe{width:100%;height:100%;border:0}'
        'audio{width:100%;margin-top:20%}</style></head><body>';
    final embed = widget.embedHtml;
    if (embed != null) return '$head$embed</body></html>';
    final tag = widget.audio ? 'audio' : 'video';
    final src = htmlAttribute(widget.url);
    final poster = widget.poster == null ? '' : ' poster="${htmlAttribute(widget.poster!)}"';
    return '$head<$tag id="m" src="$src"$poster controls playsinline preload="metadata"></$tag>'
        '<script>'
        'var m=document.getElementById("m");'
        'var s=${widget.startAt < 0 ? 0 : widget.startAt};'
        'm.playbackRate=${widget.speed};m.defaultPlaybackRate=${widget.speed};'
        'function go(){if(s>0&&(!(m.duration>0)||s<m.duration)){m.currentTime=s;}s=0;}'
        'if(m.readyState>=1){go();}else{m.addEventListener("loadedmetadata",go,{once:true});}'
        'function pos(k){if(m.duration>0){Progress.postMessage(k+","+Math.floor(m.currentTime)+","+Math.floor(m.duration));}}'
        'setInterval(function(){if(!m.paused){pos("tick");}},5000);'
        'm.addEventListener("pause",function(){pos("tick");});'
        'm.addEventListener("ended",function(){pos("ended");});'
        '</script></body></html>';
  }

  @override
  void didUpdateWidget(covariant _WebMediaPlayer old) {
    super.didUpdateWidget(old);
    if (old.speed != widget.speed) {
      final v = widget.speed;
      _controller.runJavaScript('var m=document.getElementById("m");if(m){m.playbackRate=$v;m.defaultPlaybackRate=$v;}');
    }
  }

  @override
  Widget build(BuildContext context) => WebViewWidget(controller: _controller);
}
