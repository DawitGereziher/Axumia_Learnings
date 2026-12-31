/// A course review as GET /api/reviews/course/:courseId returns it.
class ReviewModel {
  final String id;
  final String userId;
  final String authorName;
  final String? authorImage;
  final int rating;
  final String? title;
  final String? comment;
  final DateTime? createdAt;
  final bool isVerified;
  final int helpfulCount;

  ReviewModel({
    required this.id,
    required this.userId,
    required this.authorName,
    this.authorImage,
    required this.rating,
    this.title,
    this.comment,
    this.createdAt,
    this.isVerified = false,
    this.helpfulCount = 0,
  });

  factory ReviewModel.fromJson(Map<String, dynamic> json) {
    final u = json['user'];
    final name = u is Map
        ? '${u['first_name'] ?? ''} ${u['last_name'] ?? ''}'.trim()
        : '';
    final rating = num.tryParse('${json['overall_rating'] ?? json['rating'] ?? 0}') ?? 0;
    return ReviewModel(
      id: json['id']?.toString() ?? '',
      userId: json['user_id']?.toString() ?? (u is Map ? u['id']?.toString() ?? '' : ''),
      authorName: name.isNotEmpty ? name : 'Learner',
      authorImage: u is Map ? u['image']?.toString() : null,
      rating: rating.round().clamp(0, 5),
      title: _blankToNull(json['title']),
      comment: _blankToNull(json['comment']),
      createdAt: DateTime.tryParse(json['created_at']?.toString() ?? ''),
      isVerified: json['is_verified'] == true,
      helpfulCount: int.tryParse('${json['helpful_count'] ?? 0}') ?? 0,
    );
  }

  static String? _blankToNull(dynamic value) {
    final text = value?.toString().trim();
    return text == null || text.isEmpty ? null : text;
  }
}
