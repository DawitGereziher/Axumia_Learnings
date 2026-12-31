import 'dart:io';
import 'package:flutter/foundation.dart';

class ApiConstants {
  /// Set for release builds: flutter build apk --dart-define=API_BASE_URL=https://api.example.com
  static const String _configuredBaseUrl = String.fromEnvironment('API_BASE_URL');

  /// API_BASE_URL as given at build time, empty when not set (see AppConfig.releaseProblems).
  static String get configuredBaseUrl => _configuredBaseUrl;

  // Uses API_BASE_URL when given, otherwise the local development host
  static String get baseUrl {
    if (_configuredBaseUrl.isNotEmpty) return _configuredBaseUrl;
    if (kIsWeb) {
      return 'http://localhost:3000';
    }
    if (Platform.isAndroid) {
      // 10.0.2.2 points to host localhost in Android Emulator
      return 'http://10.0.2.2:3000';
    }
    return 'http://localhost:3000';
  }

  /// The web app, for pages the phone opens in the browser (privacy settings, legal texts).
  /// Set for release builds: --dart-define=WEB_BASE_URL=https://app.example.com
  static const String _configuredWebUrl = String.fromEnvironment('WEB_BASE_URL');

  /// WEB_BASE_URL as given at build time, empty when not set.
  static String get configuredWebUrl => _configuredWebUrl;
  static String get webBaseUrl {
    if (_configuredWebUrl.isNotEmpty) return _configuredWebUrl;
    if (!kIsWeb && Platform.isAndroid) return 'http://10.0.2.2:3001';
    return 'http://localhost:3001';
  }

  /// Public media (course thumbnails). Set per environment with MEDIA_BASE_URL.
  static const String r2PublicDomain = String.fromEnvironment(
    'MEDIA_BASE_URL',
    defaultValue: 'https://pub-690cc2b08ff243269c59174e79778c39.r2.dev',
  );

  // ── Auth Endpoints ──────────────────────────────────────────────────────────
  static const String login = '/auth/login';
  static const String register = '/auth/register';
  static const String refresh = '/auth/refresh';
  static const String logout = '/auth/logout';
  static const String mfaVerify = '/auth/mfa/verify';
  static const String verifyEmail = '/auth/verify-email';
  static const String resendVerification = '/auth/resend-verification';
  static const String forgotPassword = '/auth/forgot-password';
  static const String changePassword = '/auth/change-password';
  /// Which social sign-ins the server has switched on: {google, facebook, microsoft, apple}.
  static const String authProviders = '/auth/providers';
  /// Redeems the one-time code of a social sign-in for a session.
  static const String oauthExchange = '/auth/oauth/exchange';
  /// Starts a social sign-in in a web view, bound to this app's random [verifier].
  static String oauthStart(String provider, String verifier) =>
      '/auth/$provider?app_verifier=${Uri.encodeQueryComponent(verifier)}';

  // ── Privacy Endpoints (phase 7) ─────────────────────────────────────────────
  static const String privacyStatus = '/api/privacy/status';
  /// Date of birth, current terms and the marketing choice for accounts made before phase 7.
  static const String privacyOnboarding = '/api/privacy/onboarding';
  static const String deletionBlockers = '/api/privacy/deletion/blockers';
  static const String deletion = '/api/privacy/deletion';
  static const String deletionConfirm = '/api/privacy/deletion/confirm';

  // ── User & Profile Endpoints ────────────────────────────────────────────────
  static const String me = '/api/users/me';
  static const String myPreferences = '/api/users/me/preferences';
  static const String myKyc = '/api/users/me/kyc';
  static const String myPurchases = '/api/users/me/purchases';
  static const String instructors = '/api/users/instructors';
  static String instructorDetail(String id) => '/api/users/instructors/$id';

  // ── Course Endpoints ────────────────────────────────────────────────────────
  static const String courses = '/api/courses';
  static const String categories = '/api/courses/categories';
  static const String myWishlist = '/api/courses/wishlist/mine';
  static String courseDetail(String slugOrId) => '/api/courses/$slugOrId';
  static String enrollFree(String courseId) => '/api/courses/$courseId/enroll-free';
  static String lessonProgress(String lessonId) => '/api/courses/lessons/$lessonId/progress';
  static String courseProgress(String courseId) => '/api/courses/$courseId/progress';
  static String checkPurchase(String courseId) => '/api/courses/$courseId/check-purchase';
  /// Prices a coupon for a course before checkout (the code is reserved only at checkout).
  static const String validateCoupon = '/api/courses/coupons/validate';
  /// Marks a reading or PDF lesson done (video and audio complete by being watched).
  static String toggleLessonComplete(String lessonId) => '/api/courses/lessons/$lessonId/toggle-complete';
  /// The address to play or open a lesson (signed for uploaded files).
  static String lessonVideoUrl(String lessonId) => '/api/courses/lessons/$lessonId/video-url';
  /// The learner's own note on a lesson, the same one the website shows (GET and PUT).
  static String lessonNote(String lessonId) => '/api/courses/lessons/$lessonId/note';
  // Lesson Q&A (part 23)
  static String lessonQuestions(String lessonId) => '/api/courses/lessons/$lessonId/questions';
  static String questionAnswers(String questionId) => '/api/courses/questions/$questionId/answers';
  static String questionUpvote(String questionId) => '/api/courses/questions/$questionId/upvote';
  static String acceptAnswer(String answerId) => '/api/courses/answers/$answerId/accept';
  static String qaQuestion(String questionId) => '/api/courses/questions/$questionId';
  static String qaAnswer(String answerId) => '/api/courses/answers/$answerId';

  // ── Review Endpoints ────────────────────────────────────────────────────────
  /// GET lists a course's reviews (public); POST writes one (buyers only).
  static String courseReviews(String courseId) => '/api/reviews/course/$courseId';
  /// Starts a SCORM or cmi5 lesson and returns the address to open (phase 5).
  static String packageLaunch(String lessonId) => '/api/lessons/$lessonId/package/launch';
  static String materialDownload(String materialId) => '/api/courses/materials/$materialId/download-url';

  // ── In-app notifications inbox ──────────────────────────────────────────────
  static const String notifications = '/api/notifications';
  static const String notificationsUnreadCount = '/api/notifications/unread-count';
  static const String notificationsReadAll = '/api/notifications/read-all';
  static String notificationRead(String id) => '/api/notifications/${Uri.encodeComponent(id)}/read';

  // ── Certificate Endpoints ───────────────────────────────────────────────────
  static const String myCertificates = '/api/certificates';
  /// GET reads the certificate or what is still missing; POST claims it.
  static String claimCertificate(String courseId) => '/api/certificates/courses/$courseId';
  static String certificateStatus(String courseId) => '/api/certificates/courses/$courseId';
  static String certificateDownload(String certNumber) =>
      '/api/certificates/${Uri.encodeComponent(certNumber)}/download';
  /// A five-minute link to the PDF that a browser can open without the app's sign-in.
  static String certificateDownloadLink(String certNumber) =>
      '/api/certificates/${Uri.encodeComponent(certNumber)}/download-link';
  static String verifyCertificate(String certNumber) =>
      '/api/certificates/verify/${Uri.encodeComponent(certNumber)}';

  // ── Gamification Endpoints ──────────────────────────────────────────────────
  static const String myGamificationStats = '/api/gamification/me';
  static const String leaderboard = '/api/gamification/leaderboard';

  // ── Leaderboards (docs/LEADERBOARD.md) ──────────────────────────────────────
  static String learnerBoard(String period) => '/api/leaderboards/learners?period=$period';
  static String instructorBoard(String period) => '/api/leaderboards/instructors?period=$period';
  static const String leaderboardStanding = '/api/leaderboards/me';
  static const String leaderboardPreferences = '/api/leaderboards/preferences';
  static String courseWishlist(String courseId) => '/api/courses/$courseId/wishlist';

  // ── Quiz Endpoints ──────────────────────────────────────────────────────────
  static String lessonQuiz(String lessonId) => '/api/quizzes/lesson/$lessonId';
  /// Starts a server-timed attempt, or resumes the open one (phase 4).
  static String startQuizAttempt(String quizId) => '/api/quizzes/$quizId/attempts';
  static String submitQuizAttempt(String quizId) => '/api/quizzes/$quizId/attempt';
  /// Answers given so far on an open attempt (PUT); graded if time runs out first.
  static String saveQuizAnswers(String quizId, String attemptId) =>
      '/api/quizzes/$quizId/attempts/$attemptId/answers';
  static String myQuizAttempts(String quizId) => '/api/quizzes/$quizId/attempts/mine';

  // ── 1-on-1 Tutoring & Booking Endpoints ─────────────────────────────────────
  static const String myBookings = '/api/bookings/mine';
  static const String instructorBookings = '/api/bookings/instructor/mine';
  static const String createSlot = '/api/bookings/slots';
  static String deleteSlot(String slotId) => '/api/bookings/slots/$slotId';
  static String instructorSlots(String profileId) => '/api/bookings/slots/instructor/$profileId';
  static String requestBooking(String slotId) => '/api/bookings/request/$slotId';
  static String confirmBooking(String bookingId) => '/api/bookings/$bookingId/confirm';
  static String rejectBooking(String bookingId) => '/api/bookings/$bookingId/reject';
  static String cancelBooking(String bookingId) => '/api/bookings/$bookingId/cancel';

  // ── Help Requests & Escrow Endpoints ────────────────────────────────────────
  static const String helpRequests = '/api/help-requests';
  static const String myHelpRequests = '/api/help-requests/mine';
  static String helpRequestDetail(String id) => '/api/help-requests/$id';
  static String submitBid(String requestId) => '/api/help-requests/$requestId/bids';
  static String acceptBid(String bidId) => '/api/help-requests/bids/$bidId/accept';
  static String completeHelpSession(String sessionId) => '/api/help-requests/sessions/$sessionId/complete';
  static String confirmHelpSession(String sessionId) => '/api/help-requests/sessions/$sessionId/confirm';
  static String setSessionMeetingLink(String sessionId) => '/api/help-requests/sessions/$sessionId/link';

  // ── Unified Payment & Payout Endpoints ──────────────────────────────────────
  static String checkoutCourse(String courseId) => '/api/payments/courses/$courseId/checkout';
  static String checkoutBooking(String bookingId) => '/api/payments/bookings/$bookingId/checkout';
  static String checkoutHelpSession(String sessionId) => '/api/payments/help-sessions/$sessionId/checkout';
  static String verifyPayment(String txRef) => '/api/payments/verify/$txRef';
  static const String transactions = '/api/payments/transactions';
  static const String earnings = '/api/payments/instructor/earnings';
  static const String requestPayout = '/api/payments/instructor/payout-request';

  // ── Private messages (platform checklist part 26) ──────────────────────────
  static const String conversations = '/api/messages/conversations';
  static const String messagesUnread = '/api/messages/unread-count';
  static String conversation(String id) => '/api/messages/conversations/$id';
  static String conversationMessages(String id) => '/api/messages/conversations/$id/messages';
  static String conversationRead(String id) => '/api/messages/conversations/$id/read';
  static String message(String id) => '/api/messages/$id';
  static String reportMessage(String id) => '/api/messages/$id/report';
  static String blockUser(String userId) => '/api/messages/blocks/$userId';
}
