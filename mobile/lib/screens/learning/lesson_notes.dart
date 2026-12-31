import 'dart:async';
import 'package:flutter/material.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';

/// The learner's note on one lesson, saved to their account as they type, so the website shows
/// the same note (platform checklist part 18).
class LessonNotes extends StatefulWidget {
  final String lessonId;

  /// False when the person may not open the lesson; the field is then shown locked.
  final bool enabled;

  const LessonNotes({super.key, required this.lessonId, required this.enabled});

  @override
  State<LessonNotes> createState() => _LessonNotesState();
}

enum _SaveState { idle, saving, saved, failed }

class _LessonNotesState extends State<LessonNotes> {
  final _controller = TextEditingController();
  Timer? _debounce;
  bool _loading = true;
  _SaveState _state = _SaveState.idle;
  String _lastSaved = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    // Save what was typed in the last moment before the tab or lesson changed
    if (_debounce?.isActive ?? false) {
      _debounce!.cancel();
      if (_controller.text != _lastSaved) {
        ApiClient.put(ApiConstants.lessonNote(widget.lessonId), body: {'body': _controller.text});
      }
    }
    _controller.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (!widget.enabled) {
      setState(() => _loading = false);
      return;
    }
    final res = await ApiClient.get(ApiConstants.lessonNote(widget.lessonId));
    if (!mounted) return;
    final body = res.isSuccess && res.data is Map ? (res.data as Map)['body']?.toString() ?? '' : '';
    _controller.text = body;
    _lastSaved = body;
    setState(() => _loading = false);
  }

  void _onChanged(String _) {
    _debounce?.cancel();
    setState(() => _state = _SaveState.saving);
    _debounce = Timer(const Duration(milliseconds: 900), _save);
  }

  Future<void> _save() async {
    final text = _controller.text;
    final res = await ApiClient.put(ApiConstants.lessonNote(widget.lessonId), body: {'body': text});
    if (!mounted) return;
    if (res.isSuccess) _lastSaved = text;
    setState(() => _state = res.isSuccess ? _SaveState.saved : _SaveState.failed);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    if (!widget.enabled) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(l10n.notesLocked, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.textSecondary)),
        ),
      );
    }
    if (_loading) return const Center(child: CircularProgressIndicator());
    final status = switch (_state) {
      _SaveState.saving => l10n.notesSaving,
      _SaveState.saved => l10n.notesSaved,
      _SaveState.failed => l10n.notesSaveFailed,
      _SaveState.idle => '',
    };
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(
            child: TextField(
              controller: _controller,
              onChanged: _onChanged,
              maxLines: null,
              expands: true,
              maxLength: 20000,
              textAlignVertical: TextAlignVertical.top,
              keyboardType: TextInputType.multiline,
              style: const TextStyle(color: AppColors.textPrimary, fontSize: 14, height: 1.5),
              decoration: InputDecoration(
                hintText: l10n.notesHint,
                hintMaxLines: 3,
                counterText: '',
                filled: true,
                fillColor: AppColors.surfaceElevated,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
              ),
            ),
          ),
          const SizedBox(height: 6),
          Semantics(
            liveRegion: true,
            child: Text(
              status,
              style: TextStyle(
                fontSize: 12,
                color: _state == _SaveState.failed ? AppColors.error : AppColors.textMuted,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
