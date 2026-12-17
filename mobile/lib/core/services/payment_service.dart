import '../constants/api_constants.dart';
import '../network/api_client.dart';

enum PayableEntityType {
  course,
  booking,
  helpSession,
}

class PaymentInitiationResult {
  final bool isSuccess;
  final bool isDirectEnrollment;
  final String? checkoutUrl;
  final String? txRef;
  final String? errorMessage;

  /// The server settled the payment already (a 100 % coupon or the development gateway), so
  /// there is no payment page to open: the app goes straight to the result.
  final bool isSettled;

  PaymentInitiationResult({
    required this.isSuccess,
    this.isDirectEnrollment = false,
    this.checkoutUrl,
    this.txRef,
    this.errorMessage,
    this.isSettled = false,
  });

  /// True when a checkout response needs no payment page: the server says it enrolled
  /// directly, or the checkout address is already the app's own success page.
  static bool isSettledCheckout({bool? enrolledDirectly, String? checkoutUrl}) {
    if (enrolledDirectly == true) return true;
    if (checkoutUrl == null || checkoutUrl.isEmpty) return false;
    final uri = Uri.tryParse(checkoutUrl);
    return uri != null && uri.path.endsWith('/payment-success');
  }
}

/// A coupon the server accepted for a course (POST /api/courses/coupons/validate).
class CouponQuote {
  final String code;

  /// percent | fixed
  final String discountType;
  final double discountValue;
  final double? listPrice;
  final double? discount;

  /// The price after the discount, when the quote was made for a course.
  final double? amount;

  const CouponQuote({
    required this.code,
    required this.discountType,
    required this.discountValue,
    this.listPrice,
    this.discount,
    this.amount,
  });

  static double? _num(dynamic v) => v == null ? null : double.tryParse(v.toString());

  factory CouponQuote.fromJson(Map<String, dynamic> json) => CouponQuote(
        code: json['code']?.toString() ?? '',
        discountType: json['discount_type']?.toString() ?? 'percent',
        discountValue: _num(json['discount_value']) ?? 0,
        listPrice: _num(json['list_price']),
        discount: _num(json['discount']),
        amount: _num(json['amount']),
      );
}

class CouponValidationResult {
  final CouponQuote? quote;
  final String? errorMessage;

  const CouponValidationResult({this.quote, this.errorMessage});

  bool get isValid => quote != null;
}

class PaymentVerificationResult {
  final String status; // 'paid', 'pending', 'failed', 'not_found'
  final String txRef;
  final bool isVerified;
  final double? amount;
  final String? itemTitle;
  final String? entityType;
  final String? entityId;
  final String? courseSlug;
  final String? bookingId;
  final String? helpSessionId;
  final String? errorMessage;

  PaymentVerificationResult({
    required this.status,
    required this.txRef,
    required this.isVerified,
    this.amount,
    this.itemTitle,
    this.entityType,
    this.entityId,
    this.courseSlug,
    this.bookingId,
    this.helpSessionId,
    this.errorMessage,
  });

  bool get isPaid => status == 'paid';
  bool get isPending => status == 'pending';
  bool get isFailed => status == 'failed' || status == 'not_found';
}

class PaymentService {
  /// Initiates payment across Courses, Bookings, or Help Sessions.
  /// Bypasses payment gateway for free courses.
  /// [couponCode] applies to course checkouts only; the server reserves it there.
  static Future<PaymentInitiationResult> initiateCheckout({
    required PayableEntityType entityType,
    required String entityId,
    bool isFree = false,
    String? couponCode,
  }) async {
    // ── Free course direct enrollment bypass ───────────────────────────────────
    if (entityType == PayableEntityType.course && isFree) {
      final res = await ApiClient.post(ApiConstants.enrollFree(entityId));
      if (res.isSuccess) {
        return PaymentInitiationResult(
          isSuccess: true,
          isDirectEnrollment: true,
        );
      }
      return PaymentInitiationResult(
        isSuccess: false,
        errorMessage: res.errorMessage ?? 'Failed to complete free enrollment.',
      );
    }

    // ── Paid entity checkout via Chapa ─────────────────────────────────────────
    String endpoint;
    switch (entityType) {
      case PayableEntityType.course:
        endpoint = ApiConstants.checkoutCourse(entityId);
        break;
      case PayableEntityType.booking:
        endpoint = ApiConstants.checkoutBooking(entityId);
        break;
      case PayableEntityType.helpSession:
        endpoint = ApiConstants.checkoutHelpSession(entityId);
        break;
    }

    final coupon = couponCode?.trim() ?? '';
    final body = entityType == PayableEntityType.course && coupon.isNotEmpty
        ? <String, dynamic>{'couponCode': coupon}
        : <String, dynamic>{};
    final res = await ApiClient.post(endpoint, body: body);
    if (!res.isSuccess || res.data == null) {
      return PaymentInitiationResult(
        isSuccess: false,
        errorMessage: res.errorMessage ?? 'Could not initiate secure payment gateway.',
      );
    }

    final data = res.data;
    if (data is Map) {
      final checkoutUrl = data['checkoutUrl']?.toString();
      final txRef = data['txRef']?.toString();

      final settled = PaymentInitiationResult.isSettledCheckout(
        enrolledDirectly: data['enrolledDirectly'] == true,
        checkoutUrl: checkoutUrl,
      );
      if (settled || (checkoutUrl != null && checkoutUrl.isNotEmpty)) {
        return PaymentInitiationResult(
          isSuccess: true,
          checkoutUrl: checkoutUrl,
          txRef: txRef,
          isSettled: settled,
        );
      }
    }

    return PaymentInitiationResult(
      isSuccess: false,
      errorMessage: 'Payment gateway did not provide a valid checkout session URL.',
    );
  }

  /// Checks a coupon code for a course and returns the discounted price, without reserving it.
  static Future<CouponValidationResult> validateCoupon(String code, String courseId) async {
    final res = await ApiClient.post(
      ApiConstants.validateCoupon,
      body: {'code': code.trim(), 'courseId': courseId},
    );
    final data = res.data;
    if (res.isSuccess && data is Map && data['valid'] != false) {
      final quote = CouponQuote.fromJson(Map<String, dynamic>.from(data));
      if (quote.code.isNotEmpty) return CouponValidationResult(quote: quote);
    }
    return CouponValidationResult(errorMessage: res.isSuccess ? null : res.errorMessage);
  }

  /// Verifies transaction status via backend ownership-safe verify endpoint
  static Future<PaymentVerificationResult> verifyPayment(String txRef) async {
    final res = await ApiClient.get(ApiConstants.verifyPayment(txRef));
    if (!res.isSuccess || res.data == null) {
      return PaymentVerificationResult(
        status: 'failed',
        txRef: txRef,
        isVerified: false,
        errorMessage: res.errorMessage ?? 'Failed to verify transaction status.',
      );
    }

    final data = res.data;
    if (data is Map) {
      final status = data['status']?.toString() ?? 'pending';
      final verified = data['verified'] == true;
      final amount = data['amount'] != null ? (double.tryParse(data['amount'].toString()) ?? 0.0) : null;
      final itemTitle = data['itemTitle']?.toString();
      final entityType = data['entityType']?.toString();
      final entityId = data['entityId']?.toString();
      final courseSlug = data['courseSlug']?.toString();
      final bookingId = data['bookingId']?.toString();
      final helpSessionId = data['helpSessionId']?.toString();

      return PaymentVerificationResult(
        status: status,
        txRef: txRef,
        isVerified: verified,
        amount: amount,
        itemTitle: itemTitle,
        entityType: entityType,
        entityId: entityId,
        courseSlug: courseSlug,
        bookingId: bookingId,
        helpSessionId: helpSessionId,
      );
    }

    return PaymentVerificationResult(
      status: 'failed',
      txRef: txRef,
      isVerified: false,
      errorMessage: 'Invalid verification response format.',
    );
  }
}
