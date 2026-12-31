import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';
import '../../providers/auth_provider.dart';

/// Questions and answers on one lesson, the same ones the website shows (platform checklist
/// part 23). People enrolled in the course ask, answer and upvote; the person who asked or the
/// instructor marks the best answer.
class LessonQa extends StatefulWidget {
  final String lessonId;

  /// False when the person may not open the lesson.
  final bool enabled;

  const LessonQa({super.key, required this.lessonId, required this.enabled});

  @override
  State<LessonQa> createState() => _LessonQaState();
}

class _QaPost {
  final String id;
  final String userId;
  final String author;
  final bool byInstructor;
  final String title;
  final String body;
  final int upvotes;
  final bool upvoted;
  final bool accepted;
  final bool hidden;
  final List<_QaPost> answers;
  final bool viewerIsStaff;

  _QaPost({
    required this.id,
    required this.userId,
    required this.author,
    required this.byInstructor,
    required this.title,
    required this.body,
    this.upvotes = 0,
    this.upvoted = false,
    this.accepted = false,
    this.hidden = false,
    this.answers = const [],
    this.viewerIsStaff = false,
  });

  static String _name(dynamic user) {
    if (user is! Map) return '';
    return [user['first_name'], user['last_name']].where((p) => p != null && '$p'.isNotEmpty).join(' ');
  }

  factory _QaPost.question(Map q) => _QaPost(
        id: '${q['id']}',
        userId: '${q['user_id']}',
        author: _name(q['user']),
        byInstructor: q['user'] is Map && q['user']['role'] == 'instructor',
        title: '${q['title'] ?? ''}',
        body: '${q['details'] ?? ''}',
        upvotes: int.tryParse('${q['upvotes']}') ?? 0,
        upvoted: q['viewer_upvoted'] == true,
        hidden: q['is_hidden'] == true,
        viewerIsStaff: q['viewer_is_staff'] == true,
        answers: q['answers'] is List
            ? (q['answers'] as List).whereType<Map>().map(_QaPost.answer).toList()
            : const [],
      );

  factory _QaPost.answer(Map a) => _QaPost(
        id: '${a['id']}',
        userId: '${a['user_id']}',
        author: _name(a['user']),
        byInstructor: a['user'] is Map && a['user']['role'] == 'instructor',
        title: '',
        body: '${a['answer'] ?? ''}',
        accepted: a['is_accepted'] == true,
        hidden: a['is_hidden'] == true,
      );
}

class _LessonQaState extends State<LessonQa> {
  List<_QaPost>? _questions;
  String? _error;
  final Map<String, TextEditingController> _answers = {};
  String? _busy;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in _answers.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    final res = await ApiClient.get(ApiConstants.lessonQuestions(widget.lessonId));
    if (!mounted) return;
    setState(() {
      if (res.isSuccess && res.data is List) {
        _questions = (res.data as List).whereType<Map>().map(_QaPost.question).toList();
        _error = null;
      } else {
        _questions = const [];
        _error = res.statusCode == 403
            ? AppLocalizations.of(context).qaEnrolToSee
            : (res.errorMessage ?? AppLocalizations.of(context).genericError);
      }
    });
  }

  Future<void> _act(String id, Future<ApiResponse> Function() call) async {
    setState(() => _busy = id);
    final res = await call();
    if (!mounted) return;
    setState(() => _busy = null);
    if (res.isSuccess) {
      await _load();
    } else {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
        content: Text(res.errorMessage ?? AppLocalizations.of(context).genericError),
        backgroundColor: AppColors.error,
      ));
    }
  }

  Future<void> _ask() async {
    final l10n = AppLocalizations.of(context);
    final title = TextEditingController();
    final details = TextEditingController();
    final send = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l10n.qaAskTitle, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
            const SizedBox(height: 12),
            TextField(controller: title, maxLength: 200, decoration: InputDecoration(labelText: l10n.qaQuestionTitle)),
            TextField(
              controller: details,
              maxLength: 5000,
              minLines: 3,
              maxLines: 6,
              decoration: InputDecoration(labelText: l10n.qaQuestionDetails),
            ),
            const SizedBox(height: 8),
            ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: Text(l10n.qaPost)),
          ],
        ),
      ),
    );
    final t = title.text.trim();
    final d = details.text.trim();
    title.dispose();
    details.dispose();
    if (send != true || t.isEmpty || d.isEmpty) return;
    await _act('ask', () => ApiClient.post(ApiConstants.lessonQuestions(widget.lessonId), body: {'title': t, 'details': d}));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final me = context.watch<AuthProvider>().user?.id;
    final questions = _questions;
    if (questions == null) return const Center(child: CircularProgressIndicator());
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (widget.enabled)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: OutlinedButton.icon(
                onPressed: _busy == 'ask' ? null : _ask,
                icon: const Icon(Icons.add_comment_outlined, size: 18),
                label: Text(l10n.qaAskTitle),
              ),
            ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: Text(_error!, style: const TextStyle(color: AppColors.textSecondary)),
            )
          else if (questions.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 24),
              child: Text(l10n.qaEmpty, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.textMuted)),
            ),
          for (final q in questions) _question(l10n, q, me),
        ],
      ),
    );
  }

  Widget _question(AppLocalizations l10n, _QaPost q, String? me) {
    final controller = _answers.putIfAbsent(q.id, TextEditingController.new);
    final canAccept = me == q.userId || q.viewerIsStaff;
    return Card(
      margin: const EdgeInsets.only(top: 12),
      color: AppColors.surfaceElevated,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Text(q.title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                ),
                Semantics(
                  button: true,
                  toggled: q.upvoted,
                  label: l10n.qaUpvote,
                  child: TextButton.icon(
                    onPressed: _busy == q.id || me == null
                        ? null
                        : () => _act(q.id, () => ApiClient.post(ApiConstants.questionUpvote(q.id))),
                    icon: Icon(q.upvoted ? Icons.thumb_up : Icons.thumb_up_outlined, size: 16),
                    label: Text('${q.upvotes}'),
                  ),
                ),
              ],
            ),
            if (q.hidden) Text(l10n.qaHidden, style: const TextStyle(fontSize: 11, color: AppColors.warning)),
            const SizedBox(height: 4),
            Text(q.body, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, height: 1.4)),
            const SizedBox(height: 4),
            Row(
              children: [
                Expanded(
                  child: Text(
                    q.author.isEmpty ? l10n.qaLearner : q.author,
                    style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
                  ),
                ),
                if (me == q.userId || q.viewerIsStaff)
                  TextButton(
                    onPressed: _busy == q.id ? null : () => _act(q.id, () => ApiClient.delete(ApiConstants.qaQuestion(q.id))),
                    child: Text(l10n.qaDelete, style: const TextStyle(fontSize: 12)),
                  ),
              ],
            ),
            for (final a in q.answers)
              Container(
                margin: const EdgeInsets.only(top: 8),
                padding: const EdgeInsetsDirectional.only(start: 10),
                decoration: BoxDecoration(
                  border: BorderDirectional(
                    start: BorderSide(color: a.accepted ? AppColors.accentGreen : AppColors.cardBorder, width: 3),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (a.accepted)
                      Text(l10n.qaBestAnswer, style: const TextStyle(fontSize: 11, color: AppColors.accentGreen, fontWeight: FontWeight.w700)),
                    if (a.hidden) Text(l10n.qaHidden, style: const TextStyle(fontSize: 11, color: AppColors.warning)),
                    Text(a.body, style: const TextStyle(fontSize: 13, height: 1.4)),
                    Wrap(
                      spacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          '${a.author.isEmpty ? l10n.qaLearner : a.author}${a.byInstructor ? ' · ${l10n.qaInstructor}' : ''}',
                          style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
                        ),
                        if (canAccept)
                          TextButton(
                            onPressed: _busy == a.id ? null : () => _act(a.id, () => ApiClient.patch(ApiConstants.acceptAnswer(a.id))),
                            child: Text(a.accepted ? l10n.qaUnmarkBest : l10n.qaMarkBest, style: const TextStyle(fontSize: 12)),
                          ),
                        if (me == a.userId || q.viewerIsStaff)
                          TextButton(
                            onPressed: _busy == a.id ? null : () => _act(a.id, () => ApiClient.delete(ApiConstants.qaAnswer(a.id))),
                            child: Text(l10n.qaDelete, style: const TextStyle(fontSize: 12)),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            if (widget.enabled && !q.hidden)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: controller,
                        maxLength: 5000,
                        decoration: InputDecoration(hintText: l10n.qaYourAnswer, counterText: '', isDense: true),
                      ),
                    ),
                    IconButton(
                      tooltip: l10n.qaReply,
                      icon: const Icon(Icons.send_rounded),
                      onPressed: _busy == q.id
                          ? null
                          : () async {
                              final text = controller.text.trim();
                              if (text.isEmpty) return;
                              await _act(q.id, () => ApiClient.post(ApiConstants.questionAnswers(q.id), body: {'answer': text}));
                              controller.clear();
                            },
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
