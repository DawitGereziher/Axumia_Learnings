import 'package:flutter/material.dart';
import '../core/constants/api_constants.dart';
import '../core/network/api_client.dart';
import '../core/services/payment_service.dart';
import '../models/booking_model.dart';

class BookingRequestResult {
  final bool isSuccess;
  final String? checkoutUrl;
  final String? txRef;
  final BookingModel? booking;
  final String? errorMessage;

  BookingRequestResult({
    required this.isSuccess,
    this.checkoutUrl,
    this.txRef,
    this.booking,
    this.errorMessage,
  });

  /// The checkout in the shape the payment screens take.
  PaymentInitiationResult get checkout => PaymentInitiationResult(
        isSuccess: isSuccess,
        checkoutUrl: checkoutUrl,
        txRef: txRef,
        errorMessage: errorMessage,
        isSettled: PaymentInitiationResult.isSettledCheckout(checkoutUrl: checkoutUrl),
      );
}

class BookingProvider extends ChangeNotifier {
  List<BookingModel> _bookings = [];
  List<AvailabilitySlotModel> _availableSlots = [];
  List<TutorModel> _tutors = [];
  bool _isLoading = false;
  bool _isLoadingTutors = false;
  String? _error;

  List<BookingModel> get bookings => _bookings;
  List<AvailabilitySlotModel> get availableSlots => _availableSlots;
  List<TutorModel> get tutors => _tutors;
  bool get isLoading => _isLoading;
  bool get isLoadingTutors => _isLoadingTutors;
  String? get error => _error;

  Future<void> fetchMyBookings({bool isInstructor = false}) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final endpoint = isInstructor ? ApiConstants.instructorBookings : ApiConstants.myBookings;
      final res = await ApiClient.get(endpoint);
      if (res.isSuccess && res.data is List) {
        _bookings = (res.data as List)
            .map((b) => BookingModel.fromJson(b, isInstructorView: isInstructor))
            .toList();
      } else {
        _error = res.errorMessage;
      }
    } catch (_) {
      _error = 'Failed to load bookings';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> fetchTutors({String? search}) async {
    _isLoadingTutors = true;
    notifyListeners();

    try {
      final queryParams = search != null && search.isNotEmpty ? {'search': search} : null;
      final res = await ApiClient.get(
        ApiConstants.instructors,
        queryParams: queryParams,
        requiresAuth: false,
      );

      if (res.isSuccess && res.data != null) {
        final list = res.data is Map && res.data['data'] != null
            ? res.data['data'] as List
            : (res.data is List ? res.data as List : []);

        _tutors = list.map((t) => TutorModel.fromJson(t)).toList();
      }
    } catch (e) {
      debugPrint('Error fetching tutors: $e');
    } finally {
      _isLoadingTutors = false;
      notifyListeners();
    }
  }

  Future<void> fetchInstructorSlots(String profileId) async {
    _availableSlots = [];
    notifyListeners();

    final res = await ApiClient.get(
      ApiConstants.instructorSlots(profileId),
      requiresAuth: true,
    );

    if (res.isSuccess && res.data is List) {
      _availableSlots = (res.data as List)
          .map((s) => AvailabilitySlotModel.fromJson(s))
          .toList();
      notifyListeners();
    }
  }

  /// Reserves a seat. The slot sets the session type and price; the body holds only notes.
  Future<BookingRequestResult> requestBooking({
    required String slotId,
    String? notes,
  }) async {
    final trimmed = notes?.trim();
    final res = await ApiClient.post(
      ApiConstants.requestBooking(slotId),
      body: {if (trimmed != null && trimmed.isNotEmpty) 'notes': trimmed},
    );

    if (res.isSuccess && res.data is Map) {
      final data = res.data as Map;
      final bookingJson = data['booking'] is Map ? data['booking'] as Map : data;
      final booking = BookingModel.fromJson(Map<String, dynamic>.from(bookingJson));
      final checkoutUrl = data['checkoutUrl']?.toString();
      final txRef = data['txRef']?.toString();

      await fetchMyBookings();

      return BookingRequestResult(
        isSuccess: true,
        checkoutUrl: checkoutUrl,
        txRef: txRef,
        booking: booking,
      );
    }

    return BookingRequestResult(
      isSuccess: false,
      errorMessage: res.errorMessage ?? 'Failed to reserve booking slot.',
    );
  }

  /// Opens a slot. Returns null when created, otherwise the server's message.
  Future<String?> createSlot({
    required DateTime startsAt,
    required DateTime endsAt,
    String sessionType = SessionTypes.oneOnOne,
    int maxParticipants = 1,
  }) async {
    final res = await ApiClient.post(
      ApiConstants.createSlot,
      body: {
        'starts_at': startsAt.toUtc().toIso8601String(),
        'ends_at': endsAt.toUtc().toIso8601String(),
        'session_type': sessionType,
        'max_participants': maxParticipants,
      },
    );
    return res.isSuccess ? null : (res.errorMessage ?? 'Could not create the slot');
  }

  Future<bool> deleteSlot(String slotId) async {
    final res = await ApiClient.delete(ApiConstants.deleteSlot(slotId));
    return res.isSuccess;
  }

  /// Tutor accepts a paid request with a Zoom, Meet or Teams link. Null when it worked.
  Future<String?> confirmBooking(String bookingId, String meetingLink) async {
    final res = await ApiClient.patch(
      ApiConstants.confirmBooking(bookingId),
      body: {'meetingLink': meetingLink.trim()},
    );
    if (res.isSuccess) await fetchMyBookings(isInstructor: true);
    return res.isSuccess ? null : (res.errorMessage ?? 'Could not confirm the booking');
  }

  /// Tutor declines a request; the student is refunded. Null when it worked.
  Future<String?> rejectBooking(String bookingId, {String? reason}) async {
    final trimmed = reason?.trim();
    final res = await ApiClient.patch(
      ApiConstants.rejectBooking(bookingId),
      body: {if (trimmed != null && trimmed.isNotEmpty) 'reason': trimmed},
    );
    if (res.isSuccess) await fetchMyBookings(isInstructor: true);
    return res.isSuccess ? null : (res.errorMessage ?? 'Could not decline the booking');
  }

  /// Student cancels before the tutor confirms. Null when it worked.
  Future<String?> cancelBooking(String bookingId) async {
    final res = await ApiClient.delete(ApiConstants.cancelBooking(bookingId));
    if (res.isSuccess) await fetchMyBookings();
    return res.isSuccess ? null : (res.errorMessage ?? 'Could not cancel the booking');
  }
}
