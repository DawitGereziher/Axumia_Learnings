import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/constants/app_colors.dart';
import '../../core/services/payment_service.dart';
import '../../l10n/app_localizations.dart';
import '../../models/course_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/course_provider.dart';
import '../learning/lesson_player_screen.dart';
import '../payment/chapa_checkout_screen.dart';
import 'course_reviews_section.dart';

class CourseDetailScreen extends StatefulWidget {
  final String slugOrId;

  const CourseDetailScreen({super.key, required this.slugOrId});

  @override
  State<CourseDetailScreen> createState() => _CourseDetailScreenState();
}

class _CourseDetailScreenState extends State<CourseDetailScreen> {
  CourseModel? _course;
  bool _isLoading = true;
  bool _isEnrolling = false;

  /// Set when the signed-in learner owns the course (GET /api/courses/:id/check-purchase).
  String? _purchaseId;

  bool get _owned => _purchaseId != null;

  /// A coupon the server accepted for this course; its code is sent with the checkout.
  CouponQuote? _coupon;

  @override
  void initState() {
    super.initState();
    _loadCourse();
  }

  Future<void> _loadCourse() async {
    setState(() => _isLoading = true);
    final prov = context.read<CourseProvider>();
    final signedIn = context.read<AuthProvider>().isAuthenticated;
    final c = await prov.fetchCourseDetail(widget.slugOrId);
    final purchaseId = c != null && signedIn ? await prov.checkPurchase(c.id) : null;
    if (mounted) {
      setState(() {
        _course = c;
        _purchaseId = purchaseId;
        _isLoading = false;
      });
    }
  }

  /// Re-checks ownership, e.g. after returning from the payment page.
  Future<void> _refreshOwnership() async {
    final course = _course;
    if (course == null) return;
    final prov = context.read<CourseProvider>();
    final purchaseId = await prov.checkPurchase(course.id);
    if (!mounted) return;
    if (purchaseId != null && !_owned) {
      // Owners get the lesson media in the course payload.
      final fresh = await prov.fetchCourseDetail(widget.slugOrId);
      if (!mounted) return;
      setState(() {
        _purchaseId = purchaseId;
        if (fresh != null) _course = fresh;
      });
    }
  }

  Future<void> _handleEnroll() async {
    final course = _course;
    if (course == null) return;

    setState(() => _isEnrolling = true);
    final res = await PaymentService.initiateCheckout(
      entityType: PayableEntityType.course,
      entityId: course.id,
      isFree: course.isFree,
      couponCode: course.isFree ? null : _coupon?.code,
    );
    if (!mounted) return;
    setState(() => _isEnrolling = false);

    if (!res.isSuccess) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(res.errorMessage ?? AppLocalizations.of(context).paymentStartFailed),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    if (res.isDirectEnrollment) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(AppLocalizations.of(context).enrolledSuccess), backgroundColor: AppColors.accentGreen),
      );
      await _refreshOwnership();
      if (mounted) _openClassroom();
      return;
    }

    // Paid checkout: the payment page, or the result straight away when the server settled it.
    await openCheckout(
      context,
      result: res,
      itemTitle: course.title,
      entityType: PayableEntityType.course,
    );
    if (mounted) await _refreshOwnership();
  }

  /// Asks for a coupon code and checks it with the server before checkout.
  Future<void> _openCouponDialog() async {
    final course = _course;
    if (course == null) return;
    final quote = await showDialog<CouponQuote>(
      context: context,
      builder: (_) => _CouponDialog(courseId: course.id),
    );
    if (!mounted || quote == null) return;
    setState(() => _coupon = quote);
  }

  Widget _buildCouponRow(AppLocalizations l10n) {
    final coupon = _coupon;
    if (coupon == null) {
      return Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          onPressed: _isEnrolling ? null : _openCouponDialog,
          icon: const Icon(Icons.local_offer_outlined, size: 16),
          label: Text(l10n.haveCoupon),
        ),
      );
    }
    final discount = (coupon.discount ?? 0).toStringAsFixed(0);
    return Row(
      children: [
        const Icon(Icons.check_circle_rounded, size: 16, color: AppColors.accentGreen),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            l10n.couponApplied.replaceAll('{code}', coupon.code).replaceAll('{discount}', discount),
            style: const TextStyle(fontSize: 12, color: AppColors.accentGreen),
          ),
        ),
        IconButton(
          tooltip: l10n.removeCoupon,
          icon: const Icon(Icons.close_rounded, size: 18, color: AppColors.textMuted),
          onPressed: _isEnrolling ? null : () => setState(() => _coupon = null),
        ),
      ],
    );
  }

  /// Opens the classroom; owners continue where they stopped, others see the free previews.
  Future<void> _openClassroom([LessonModel? lesson]) async {
    final course = _course;
    if (course == null) return;
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => LessonPlayerScreen(course: course, currentLesson: lesson),
      ),
    );
  }

  void _onLessonTap(LessonModel lesson) {
    if (_owned || lesson.isPreview) {
      _openClassroom(lesson);
      return;
    }
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(AppLocalizations.of(context).buyToOpenLesson)),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_isLoading) {
      return const Scaffold(
        body: Center(child: CircularProgressIndicator(color: AppColors.primary)),
      );
    }

    if (_course == null) {
      return Scaffold(
        appBar: AppBar(),
        body: Center(child: Text(AppLocalizations.of(context).courseNotFound)),
      );
    }

    final totalLessons = _course!.sections.fold<int>(
      0,
      (sum, sec) => sum + sec.lessons.length,
    );

    return Scaffold(
      body: CustomScrollView(
        slivers: [
          // Collapsible App Bar with Course Image
          SliverAppBar(
            expandedHeight: 220,
            pinned: true,
            actions: [
              Consumer<CourseProvider>(
                builder: (context, prov, _) {
                  final isSaved = prov.isWishlisted(_course!.id);
                  return IconButton(
                    icon: Icon(
                      isSaved ? Icons.favorite_rounded : Icons.favorite_border_rounded,
                      color: isSaved ? AppColors.accentRose : Colors.white,
                    ),
                    tooltip: isSaved ? 'Remove from wishlist' : 'Add to wishlist',
                    onPressed: () async {
                      final messenger = ScaffoldMessenger.of(context);
                      final error = await prov.toggleWishlist(_course!);
                      if (error != null) {
                        messenger.showSnackBar(
                          SnackBar(content: Text(error), backgroundColor: AppColors.error),
                        );
                      }
                    },
                  );
                },
              ),
            ],
            flexibleSpace: FlexibleSpaceBar(
              background: _course!.fullThumbnailUrl != null
                  ? Image.network(
                      _course!.fullThumbnailUrl!,
                      fit: BoxFit.cover,
                      errorBuilder: (_, __, ___) => Container(
                        color: AppColors.surfaceElevated,
                        padding: const EdgeInsets.all(24),
                        child: Center(
                          child: Image.asset(
                            'assets/course-icon.png',
                            fit: BoxFit.contain,
                          ),
                        ),
                      ),
                    )
                  : Container(
                      color: AppColors.surfaceElevated,
                      padding: const EdgeInsets.all(24),
                      child: Center(
                        child: Image.asset(
                          'assets/course-icon.png',
                          fit: BoxFit.contain,
                        ),
                      ),
                    ),
            ),
          ),

          // Course Body
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Title
                  Text(
                    _course!.title,
                    style: Theme.of(context).textTheme.displayLarge?.copyWith(
                          fontSize: 22,
                          fontWeight: FontWeight.w800,
                          height: 1.3,
                        ),
                  ),
                  const SizedBox(height: 12),

                  // Rating & Students Row
                  Row(
                    children: [
                      if (_course!.avgRating > 0) ...[
                        const Icon(Icons.star_rounded, size: 18, color: AppColors.accentAmber),
                        const SizedBox(width: 4),
                        Text(
                          _course!.avgRating.toStringAsFixed(1),
                          style: const TextStyle(fontWeight: FontWeight.bold, color: AppColors.accentAmber),
                        ),
                        const SizedBox(width: 10),
                      ],
                      Text(
                        '${_course!.totalStudents} students',
                        style: const TextStyle(color: AppColors.textMuted, fontSize: 13),
                      ),
                      const SizedBox(width: 10),
                      Text('· $totalLessons lessons', style: const TextStyle(color: AppColors.textMuted, fontSize: 13)),
                    ],
                  ),
                  const SizedBox(height: 16),

                  // Instructor Card
                  if (_course!.instructor != null)
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: AppColors.cardBorder),
                      ),
                      child: Row(
                        children: [
                          CircleAvatar(
                            radius: 20,
                            backgroundColor: AppColors.primary.withOpacity(0.2),
                            child: Text(
                              _course!.instructor!.name[0],
                              style: const TextStyle(color: AppColors.primaryLight, fontWeight: FontWeight.bold),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  _course!.instructor!.name,
                                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                                ),
                                if (_course!.instructor!.headline != null)
                                  Text(
                                    _course!.instructor!.headline!,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
                                  ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  const SizedBox(height: 20),

                  // A draft or archived course says who sees it (docs/COURSE_FLOW.md)
                  if (_course!.isArchived || _course!.isDraft) ...[
                    Semantics(
                      container: true,
                      child: Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: AppColors.cardBorder),
                        ),
                        child: Text(
                          _course!.isArchived
                              ? AppLocalizations.of(context).courseArchivedNotice
                              : AppLocalizations.of(context).courseDraftNotice,
                          style: const TextStyle(color: AppColors.textPrimary, fontSize: 13, height: 1.4),
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                  ],

                  // What you'll learn
                  if (_course!.learningObjectives.isNotEmpty) ...[
                    Text(AppLocalizations.of(context).whatYoullLearn,
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                    const SizedBox(height: 8),
                    ..._course!.learningObjectives.map((o) => Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const ExcludeSemantics(
                                child: Padding(
                                  padding: EdgeInsets.only(top: 2, right: 8),
                                  child: Icon(Icons.check_rounded, size: 18, color: AppColors.accentGreen),
                                ),
                              ),
                              Expanded(
                                child: Text(o, style: const TextStyle(color: AppColors.textSecondary, height: 1.4, fontSize: 14)),
                              ),
                            ],
                          ),
                        )),
                    const SizedBox(height: 20),
                  ],

                  // Description
                  if (_course!.description != null && _course!.description!.isNotEmpty) ...[
                    Text(AppLocalizations.of(context).aboutCourse, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                    const SizedBox(height: 8),
                    Text(
                      _course!.description!,
                      style: const TextStyle(color: AppColors.textSecondary, height: 1.5, fontSize: 14),
                    ),
                    const SizedBox(height: 24),
                  ],

                  // Requirements
                  if (_course!.prerequisites.isNotEmpty) ...[
                    Text(AppLocalizations.of(context).courseRequirements,
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                    const SizedBox(height: 8),
                    ..._course!.prerequisites.map((p) => Padding(
                          padding: const EdgeInsets.only(bottom: 4),
                          child: Text('• $p', style: const TextStyle(color: AppColors.textSecondary, height: 1.4, fontSize: 14)),
                        )),
                    const SizedBox(height: 24),
                  ],

                  // Curriculum Header
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(AppLocalizations.of(context).curriculumHeading, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                      Flexible(
                        child: Text(
                          AppLocalizations.of(context)
                              .curriculumSummary
                              .replaceAll('{sections}', '${_course!.sections.length}')
                              .replaceAll('{lessons}', '$totalLessons'),
                          textAlign: TextAlign.end,
                          style: const TextStyle(color: AppColors.textMuted, fontSize: 12),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),

                  // Sections List
                  ..._course!.sections.map((section) {
                    return Container(
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: AppColors.cardBorder),
                      ),
                      child: ExpansionTile(
                        initiallyExpanded: true,
                        title: Text(
                          // Lessons outside any section come last, under a title of our own
                          section.id == 'curriculum'
                              ? (_course!.sections.length > 1
                                  ? AppLocalizations.of(context).otherLessons
                                  : AppLocalizations.of(context).curriculumHeading)
                              : section.title,
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: AppColors.textPrimary),
                        ),
                        subtitle: Text(
                          AppLocalizations.of(context).sectionLessonCount.replaceAll('{count}', '${section.lessons.length}'),
                          style: const TextStyle(color: AppColors.textMuted, fontSize: 11),
                        ),
                        children: section.lessons.map((lesson) {
                          final openable = _owned || lesson.isPreview;
                          return ListTile(
                            leading: Icon(
                              openable ? Icons.play_circle_outline_rounded : Icons.lock_outline_rounded,
                              color: openable ? AppColors.primaryLight : AppColors.textMuted,
                              size: 22,
                            ),
                            title: Text(lesson.title, style: const TextStyle(fontSize: 13, color: AppColors.textSecondary)),
                            subtitle: !_owned && lesson.isPreview
                                ? Text(
                                    AppLocalizations.of(context).previewLesson,
                                    style: const TextStyle(color: AppColors.accentGreen, fontSize: 11),
                                  )
                                : null,
                            trailing: lesson.durationMinutes > 0
                                ? Text(AppLocalizations.of(context).lessonMinutes.replaceAll('{minutes}', '${lesson.durationMinutes}'),
                                    style: const TextStyle(color: AppColors.textMuted, fontSize: 11))
                                : null,
                            onTap: () => _onLessonTap(lesson),
                          );
                        }).toList(),
                      ),
                    );
                  }),
                  if (totalLessons == 0)
                    Text(
                      AppLocalizations.of(context).courseHasNoLessons,
                      style: const TextStyle(color: AppColors.textMuted, fontSize: 13),
                    ),
                  const SizedBox(height: 24),

                  // Reviews (R-07): owners can write one
                  CourseReviewsSection(
                    courseId: _course!.id,
                    canWrite: _owned,
                    onReviewed: _loadCourse,
                  ),
                  const SizedBox(height: 80), // Padding for sticky bottom bar
                ],
              ),
            ),
          ),
        ],
      ),
      bottomNavigationBar: Container(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
        decoration: BoxDecoration(
          color: AppColors.surface,
          border: const Border(top: BorderSide(color: AppColors.cardBorder)),
          boxShadow: [
            BoxShadow(color: Colors.black.withOpacity(0.3), blurRadius: 10, offset: const Offset(0, -4)),
          ],
        ),
        child: _owned
            ? ElevatedButton.icon(
                onPressed: totalLessons == 0 ? null : () => _openClassroom(),
                icon: const Icon(Icons.play_arrow_rounded),
                label: Text(AppLocalizations.of(context).continueLearning),
              )
            : Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (!_course!.isFree) _buildCouponRow(AppLocalizations.of(context)),
                  Row(
                    children: [
                      Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(AppLocalizations.of(context).totalPrice, style: const TextStyle(color: AppColors.textMuted, fontSize: 11)),
                          Text(
                            _course!.isFree
                                ? AppLocalizations.of(context).priceFree
                                : '${(_coupon?.amount ?? _course!.price).toStringAsFixed(0)} ETB',
                            style: TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.w800,
                              color: _course!.isFree ? AppColors.accentGreen : AppColors.primaryLight,
                            ),
                          ),
                          if (!_course!.isFree && (_coupon?.discount ?? 0) > 0)
                            Text(
                              '${_course!.price.toStringAsFixed(0)} ETB',
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.textMuted,
                                decoration: TextDecoration.lineThrough,
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(width: 24),
                      Expanded(
                        child: ElevatedButton(
                          onPressed: _isEnrolling ? null : _handleEnroll,
                          child: _isEnrolling
                              ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                              : Text(_course!.isFree ? AppLocalizations.of(context).enrollForFree : AppLocalizations.of(context).buyCourse),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
      ),
    );
  }
}

/// Asks for a coupon code and checks it with the server; pops the accepted quote.
class _CouponDialog extends StatefulWidget {
  final String courseId;

  const _CouponDialog({required this.courseId});

  @override
  State<_CouponDialog> createState() => _CouponDialogState();
}

class _CouponDialogState extends State<_CouponDialog> {
  final TextEditingController _controller = TextEditingController();
  bool _checking = false;
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _apply() async {
    final code = _controller.text.trim();
    if (code.isEmpty || _checking) return;
    setState(() {
      _checking = true;
      _error = null;
    });
    final res = await PaymentService.validateCoupon(code, widget.courseId);
    if (!mounted) return;
    if (res.isValid) {
      Navigator.of(context).pop(res.quote);
      return;
    }
    setState(() {
      _checking = false;
      _error = res.errorMessage ?? AppLocalizations.of(context).couponInvalid;
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return AlertDialog(
      backgroundColor: AppColors.surface,
      title: Text(l10n.couponCode),
      content: TextField(
        controller: _controller,
        autofocus: true,
        maxLength: 40,
        textCapitalization: TextCapitalization.characters,
        textInputAction: TextInputAction.done,
        onSubmitted: (_) => _apply(),
        onChanged: (_) {
          if (_error != null) setState(() => _error = null);
        },
        decoration: InputDecoration(
          hintText: l10n.couponCode,
          errorText: _error,
          errorMaxLines: 3,
        ),
      ),
      actions: [
        TextButton(
          onPressed: _checking ? null : () => Navigator.of(context).pop(),
          child: Text(l10n.cancel),
        ),
        ElevatedButton(
          onPressed: _checking ? null : _apply,
          child: _checking
              ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : Text(l10n.applyCoupon),
        ),
      ],
    );
  }
}
