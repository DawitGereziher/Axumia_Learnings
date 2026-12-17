import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:axumia_learning/core/network/api_client.dart';
import 'package:axumia_learning/core/services/payment_service.dart';
import 'package:axumia_learning/core/utils/media_utils.dart';
import 'package:axumia_learning/providers/auth_provider.dart';

void main() {
  group('extractYoutubeVideoId', () {
    test('reads watch, short, embed and shorts addresses', () {
      expect(extractYoutubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1'), 'dQw4w9WgXcQ');
      expect(extractYoutubeVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
      expect(extractYoutubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
      expect(extractYoutubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
      expect(extractYoutubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    });

    test('returns null for anything else', () {
      expect(extractYoutubeVideoId(null), isNull);
      expect(extractYoutubeVideoId(''), isNull);
      expect(extractYoutubeVideoId('https://example.com/video.mp4'), isNull);
    });
  });

  test('plainTextFromHtml keeps paragraphs and list items readable', () {
    const html = '<p>Hello &amp; welcome</p><ul><li>One</li><li>Two</li></ul><p>Line<br/>break</p>';
    expect(plainTextFromHtml(html), 'Hello & welcome\n• One\n• Two\n\nLine\nbreak');
    expect(plainTextFromHtml(null), '');
  });

  test('htmlAttribute escapes quotes and tags', () {
    expect(htmlAttribute('a"b<c>&'), 'a&quot;b&lt;c&gt;&amp;');
  });

  group('PaymentInitiationResult.isSettledCheckout', () {
    test('is settled for direct enrolment and the success page', () {
      expect(PaymentInitiationResult.isSettledCheckout(enrolledDirectly: true), isTrue);
      expect(
        PaymentInitiationResult.isSettledCheckout(checkoutUrl: 'https://axumia.example/payment-success?ref=tx1'),
        isTrue,
      );
    });

    test('is not settled for a payment page', () {
      expect(PaymentInitiationResult.isSettledCheckout(checkoutUrl: 'https://checkout.chapa.co/checkout/payment/abc'), isFalse);
      expect(PaymentInitiationResult.isSettledCheckout(), isFalse);
    });
  });

  test('CouponQuote.fromJson reads a course quote', () {
    final q = CouponQuote.fromJson({
      'code': 'SAVE20',
      'discount_type': 'percent',
      'discount_value': 20,
      'list_price': 500,
      'discount': 100,
      'amount': '400',
      'valid': true,
    });
    expect(q.code, 'SAVE20');
    expect(q.discountType, 'percent');
    expect(q.discountValue, 20);
    expect(q.discount, 100);
    expect(q.amount, 400);
  });

  group('AuthProvider.isSessionInvalid', () {
    test('ends the session for a disabled or locked account', () {
      expect(AuthProvider.isSessionInvalid(statusCode: 403, code: 'ACCOUNT_DISABLED', hasRefreshToken: true), isTrue);
      expect(AuthProvider.isSessionInvalid(statusCode: 403, code: 'ACCOUNT_LOCKED', hasRefreshToken: true), isTrue);
    });

    test('ends it for a 401 only when no refresh token is left', () {
      expect(AuthProvider.isSessionInvalid(statusCode: 401, hasRefreshToken: false), isTrue);
      expect(AuthProvider.isSessionInvalid(statusCode: 401, hasRefreshToken: true), isFalse);
    });

    test('keeps it for network and server errors', () {
      expect(AuthProvider.isSessionInvalid(statusCode: 0, hasRefreshToken: false), isFalse);
      expect(AuthProvider.isSessionInvalid(statusCode: 500, hasRefreshToken: true), isFalse);
    });
  });

  group('ApiClient.handleResponse', () {
    test('joins validation messages and keeps the code', () {
      final res = ApiClient.handleResponse(http.Response(
        '{"message":["overall_rating must be at least 1","comment is too long"],"code":"VALIDATION"}',
        400,
      ));
      expect(res.isSuccess, isFalse);
      expect(res.errorMessage, 'overall_rating must be at least 1, comment is too long');
      expect(res.code, 'VALIDATION');
    });

    test('reads the D-auth error field', () {
      final res = ApiClient.handleResponse(http.Response('{"error":"Invalid code","code":"INVALID_CODE"}', 400));
      expect(res.errorMessage, 'Invalid code');
      expect(res.code, 'INVALID_CODE');
    });

    test('passes data through on success', () {
      final res = ApiClient.handleResponse(http.Response('{"ok":true}', 200));
      expect(res.isSuccess, isTrue);
      expect(res.errorMessage, isNull);
      expect((res.data as Map)['ok'], isTrue);
    });
  });
}
