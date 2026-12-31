import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';
import '../../models/review_model.dart';
import '../../providers/auth_provider.dart';

/// The reviews on a course page. Learners who own the course and have not reviewed it yet
/// can write one (POST /api/reviews/course/:courseId).
class CourseReviewsSection extends StatefulWidget {
  final String courseId;
  final bool canWrite;

  /// Called after a review was posted, so the page can refresh its rating.
  final VoidCallback? onReviewed;

  const CourseReviewsSection({
    super.key,
    required this.courseId,
    required this.canWrite,
    this.onReviewed,
  });

  @override
  State<CourseReviewsSection> createState() => _CourseReviewsSectionState();
}

class _CourseReviewsSectionState extends State<CourseReviewsSection> {
  static const int _pageSize = 10;

  List<ReviewModel> _reviews = [];
  bool _loading = true;
  bool _hasMore = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load({bool more = false}) async {
    if (!more) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    final res = await ApiClient.get(
      ApiConstants.courseReviews(widget.courseId),
      queryParams: {'limit': _pageSize, 'offset': more ? _reviews.length : 0},
      requiresAuth: false,
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.isSuccess && res.data is List) {
        final page = (res.data as List)
            .whereType<Map>()
            .map((e) => ReviewModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _reviews = more ? [..._reviews, ...page] : page;
        _hasMore = page.length >= _pageSize;
      } else {
        _error = res.errorMessage;
      }
    });
  }

  Future<void> _write() async {
    final posted = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      builder: (_) => _WriteReviewSheet(courseId: widget.courseId),
    );
    if (posted == true && mounted) {
      await _load();
      widget.onReviewed?.call();
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final userId = context.watch<AuthProvider>().user?.id;
    final alreadyReviewed = userId != null && _reviews.any((r) => r.userId == userId);
    final dates = MaterialLocalizations.of(context);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(l10n.reviews, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            ),
            if (widget.canWrite && !alreadyReviewed && !_loading)
              TextButton.icon(
                onPressed: _write,
                icon: const Icon(Icons.rate_review_outlined, size: 18),
                label: Text(l10n.writeReview),
              ),
          ],
        ),
        const SizedBox(height: 8),
        if (_loading)
          const Padding(
            padding: EdgeInsets.all(16),
            child: Center(child: CircularProgressIndicator(color: AppColors.primary)),
          )
        else if (_error != null)
          Text(_error!, style: const TextStyle(color: AppColors.error, fontSize: 13))
        else if (_reviews.isEmpty)
          Text(l10n.noReviewsYet, style: const TextStyle(color: AppColors.textMuted, fontSize: 13))
        else ...[
          for (final r in _reviews)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: AppColors.cardBorder),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          r.authorName,
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                        ),
                      ),
                      _Stars(rating: r.rating),
                    ],
                  ),
                  if (r.createdAt != null)
                    Text(
                      dates.formatMediumDate(r.createdAt!.toLocal()),
                      style: const TextStyle(color: AppColors.textMuted, fontSize: 11),
                    ),
                  if (r.title != null) ...[
                    const SizedBox(height: 6),
                    Text(r.title!, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                  ],
                  if (r.comment != null) ...[
                    const SizedBox(height: 4),
                    Text(r.comment!, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, height: 1.4)),
                  ],
                ],
              ),
            ),
          if (_hasMore)
            Center(
              child: TextButton(onPressed: () => _load(more: true), child: Text(l10n.showMore)),
            ),
        ],
      ],
    );
  }
}

class _Stars extends StatelessWidget {
  final int rating;

  const _Stars({required this.rating});

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (var i = 1; i <= 5; i++)
          Icon(
            i <= rating ? Icons.star_rounded : Icons.star_outline_rounded,
            size: 16,
            color: AppColors.accentAmber,
          ),
      ],
    );
  }
}

class _WriteReviewSheet extends StatefulWidget {
  final String courseId;

  const _WriteReviewSheet({required this.courseId});

  @override
  State<_WriteReviewSheet> createState() => _WriteReviewSheetState();
}

class _WriteReviewSheetState extends State<_WriteReviewSheet> {
  final _title = TextEditingController();
  final _comment = TextEditingController();
  int _rating = 0;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _title.dispose();
    _comment.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final l10n = AppLocalizations.of(context);
    if (_rating < 1) {
      setState(() => _error = l10n.chooseRating);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final res = await ApiClient.post(ApiConstants.courseReviews(widget.courseId), body: {
      'overall_rating': _rating,
      if (_title.text.trim().isNotEmpty) 'title': _title.text.trim(),
      if (_comment.text.trim().isNotEmpty) 'comment': _comment.text.trim(),
    });
    if (!mounted) return;
    if (res.isSuccess) {
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _busy = false;
      _error = res.errorMessage ?? l10n.genericError;
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 20,
        bottom: MediaQuery.of(context).viewInsets.bottom + 20,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l10n.writeReview, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
          const SizedBox(height: 12),
          Row(
            children: [
              for (var i = 1; i <= 5; i++)
                IconButton(
                  tooltip: '$i',
                  onPressed: _busy ? null : () => setState(() => _rating = i),
                  icon: Icon(
                    i <= _rating ? Icons.star_rounded : Icons.star_outline_rounded,
                    color: AppColors.accentAmber,
                    size: 32,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _title,
            maxLength: 200,
            decoration: InputDecoration(labelText: l10n.reviewTitleLabel),
          ),
          TextField(
            controller: _comment,
            maxLines: 4,
            maxLength: 5000,
            decoration: InputDecoration(labelText: l10n.reviewCommentLabel),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(_error!, style: const TextStyle(color: AppColors.error, fontSize: 13)),
            ),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              onPressed: _busy ? null : _submit,
              child: _busy
                  ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : Text(l10n.postReview),
            ),
          ),
        ],
      ),
    );
  }
}
