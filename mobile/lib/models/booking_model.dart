/// Session types a slot can have, with the most seats the server allows for each.
class SessionTypes {
  SessionTypes._();

  static const oneOnOne = '1-on-1';
  static const oneOnMany = '1-on-many';
  static const groupClass = 'group-class';

  static const all = [oneOnOne, oneOnMany, groupClass];

  /// Seat limits the server enforces (POST /api/bookings/slots).
  static int maxSeats(String type) {
    switch (type) {
      case oneOnMany:
        return 5;
      case groupClass:
        return 20;
      default:
        return 1;
    }
  }
}

class BookingModel {
  final String id;

  /// awaiting_payment | pending | confirmed | completed | cancelled | no_show
  final String status;
  final String? meetingLink;
  final String? notes;
  final String? sessionType;
  final DateTime? startsAt;
  final DateTime? endsAt;
  final String otherPartyName;
  final String? otherPartyEmail;
  final double? pricePaid;
  final String? instructorId;

  BookingModel({
    required this.id,
    required this.status,
    this.meetingLink,
    this.notes,
    this.sessionType,
    this.startsAt,
    this.endsAt,
    required this.otherPartyName,
    this.otherPartyEmail,
    this.pricePaid,
    this.instructorId,
  });

  bool get isAwaitingPayment => status == 'awaiting_payment';
  bool get isPending => status == 'pending' || status == 'requested';
  bool get isConfirmed => status == 'confirmed';
  bool get isCompleted => status == 'completed';
  bool get isCancelled => status == 'cancelled';
  bool get isNoShow => status == 'no_show';

  /// The student may cancel before the tutor confirms.
  bool get studentCanCancel => isAwaitingPayment || isPending;

  /// The tutor answers paid requests (confirm with a meeting link, or decline).
  bool get instructorCanAnswer => isPending;

  factory BookingModel.fromJson(Map<String, dynamic> json, {bool isInstructorView = false}) {
    final slot = json['slot'] is Map ? json['slot'] as Map : null;
    final start = DateTime.tryParse(slot?['starts_at']?.toString() ?? '');
    final end = DateTime.tryParse(slot?['ends_at']?.toString() ?? '');

    String name = '';
    String? email;
    final student = json['student'];
    final instructor = json['instructor'];
    if (isInstructorView && student is Map) {
      name = '${student['first_name'] ?? ''} ${student['last_name'] ?? ''}'.trim();
      email = student['email']?.toString();
    } else if (instructor is Map && instructor['user'] is Map) {
      final u = instructor['user'] as Map;
      name = '${u['first_name'] ?? ''} ${u['last_name'] ?? ''}'.trim();
      email = u['email']?.toString();
    }

    final price = json['price_paid'];
    return BookingModel(
      id: json['id']?.toString() ?? '',
      status: json['status']?.toString() ?? 'pending',
      meetingLink: json['meeting_link']?.toString(),
      notes: json['notes']?.toString(),
      sessionType: json['session_type']?.toString() ?? slot?['session_type']?.toString(),
      startsAt: start,
      endsAt: end,
      otherPartyName: name.isNotEmpty ? name : 'Tutor / Student',
      otherPartyEmail: email,
      pricePaid: price == null ? null : double.tryParse(price.toString()),
      instructorId: json['instructor_id']?.toString(),
    );
  }
}

class AvailabilitySlotModel {
  final String id;
  final DateTime startsAt;
  final DateTime endsAt;
  final bool isBooked;
  final int currentParticipants;
  final int maxParticipants;

  /// '1-on-1', '1-on-many' or 'group-class', set by the tutor.
  final String sessionType;

  /// What one seat costs, as the server prices it (null when it did not send a price).
  final double? price;

  AvailabilitySlotModel({
    required this.id,
    required this.startsAt,
    required this.endsAt,
    required this.isBooked,
    this.currentParticipants = 0,
    this.maxParticipants = 1,
    this.sessionType = SessionTypes.oneOnOne,
    this.price,
  });

  bool get isFull => isBooked || currentParticipants >= maxParticipants;
  int get seatsLeft => (maxParticipants - currentParticipants).clamp(0, maxParticipants);

  factory AvailabilitySlotModel.fromJson(Map<String, dynamic> json) {
    final price = json['price'];
    return AvailabilitySlotModel(
      id: json['id']?.toString() ?? '',
      startsAt: DateTime.tryParse(json['starts_at']?.toString() ?? '') ?? DateTime.now(),
      endsAt: DateTime.tryParse(json['ends_at']?.toString() ?? '') ?? DateTime.now(),
      isBooked: json['is_booked'] == true,
      currentParticipants: int.tryParse(json['current_participants']?.toString() ?? '0') ?? 0,
      maxParticipants: int.tryParse(json['max_participants']?.toString() ?? '1') ?? 1,
      sessionType: json['session_type']?.toString() ?? SessionTypes.oneOnOne,
      price: price == null ? null : double.tryParse(price.toString()),
    );
  }
}

class TutorModel {
  final String id;
  final String profileId;
  final String name;
  final String? email;
  final String? avatar;
  final String? headline;
  final String? bio;
  final double hourlyRate;
  final double avgRating;
  final int totalStudents;
  final List<String> skills;

  TutorModel({
    required this.id,
    required this.profileId,
    required this.name,
    this.email,
    this.avatar,
    this.headline,
    this.bio,
    this.hourlyRate = 500.0,
    this.avgRating = 0.0,
    this.totalStudents = 0,
    this.skills = const [],
  });

  factory TutorModel.fromJson(Map<String, dynamic> json) {
    final profile = json['instructorProfile'] ?? json;
    final user = json['user'] ?? json;

    final name = '${user['first_name'] ?? ''} ${user['last_name'] ?? ''}'.trim();
    return TutorModel(
      id: user['id']?.toString() ?? profile['user_id']?.toString() ?? '',
      profileId: profile['id']?.toString() ?? '',
      name: name.isNotEmpty ? name : 'Verified Instructor',
      email: user['email']?.toString(),
      avatar: user['image']?.toString() ?? profile['profile_image']?.toString(),
      headline: profile['headline']?.toString() ?? 'Verified Tutor on AXumia',
      bio: profile['bio']?.toString(),
      hourlyRate: double.tryParse(profile['hourly_rate']?.toString() ?? '500') ?? 500.0,
      avgRating: double.tryParse(profile['avg_rating']?.toString() ?? '0') ?? 0.0,
      totalStudents: int.tryParse(profile['total_students']?.toString() ?? '0') ?? 0,
      skills: (profile['skills'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? [],
    );
  }
}
