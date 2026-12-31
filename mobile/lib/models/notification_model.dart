/// One entry of the signed-in user's in-app inbox, as GET /api/notifications lists it.
class NotificationModel {
  final String id;
  final String type;
  final String title;
  final String body;

  /// A path inside the web app (e.g. /instructor/bookings), or null.
  final String? link;
  final DateTime? readAt;
  final DateTime? createdAt;

  const NotificationModel({
    required this.id,
    required this.type,
    required this.title,
    required this.body,
    this.link,
    this.readAt,
    this.createdAt,
  });

  bool get isUnread => readAt == null;

  NotificationModel markedRead() => NotificationModel(
        id: id,
        type: type,
        title: title,
        body: body,
        link: link,
        readAt: readAt ?? DateTime.now(),
        createdAt: createdAt,
      );

  factory NotificationModel.fromJson(Map<String, dynamic> json) {
    DateTime? date(Object? v) => v is String ? DateTime.tryParse(v) : null;
    final link = json['link'];
    return NotificationModel(
      id: json['id']?.toString() ?? '',
      type: json['type']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      body: json['body']?.toString() ?? '',
      link: link is String && link.startsWith('/') && !link.startsWith('//') ? link : null,
      readAt: date(json['read_at']),
      createdAt: date(json['created_at']),
    );
  }
}
