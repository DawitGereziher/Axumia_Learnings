import 'package:flutter_test/flutter_test.dart';
import 'package:axumia_learning/models/certificate_model.dart';
import 'package:axumia_learning/models/help_request_model.dart';
import 'package:axumia_learning/models/review_model.dart';

void main() {
  test('HelpSessionModel reads the helper and what the helper may do', () {
    final s = HelpSessionModel.fromJson({
      'id': 'hs1',
      'status': 'in_progress',
      'helper_id': 'profile-7',
      'bid_id': 'bid-1',
      'actual_hours': '1.5',
    });
    expect(s.helperId, 'profile-7');
    expect(s.bidId, 'bid-1');
    expect(s.actualHours, 1.5);
    expect(s.isLive, isTrue);
    expect(s.helperCanComplete, isTrue);
    expect(HelpSessionModel.fromJson({'id': 'x', 'status': 'awaiting_payment'}).helperCanComplete, isFalse);
  });

  test('ReviewModel reads the rating, author and text', () {
    final r = ReviewModel.fromJson({
      'id': 'r1',
      'user_id': 'u1',
      'overall_rating': 4,
      'title': '  ',
      'comment': 'Clear lessons',
      'created_at': '2026-11-01T10:00:00Z',
      'is_verified': true,
      'user': {'first_name': 'Hana', 'last_name': 'G'},
    });
    expect(r.rating, 4);
    expect(r.authorName, 'Hana G');
    expect(r.title, isNull);
    expect(r.comment, 'Clear lessons');
    expect(r.isVerified, isTrue);
    expect(r.createdAt, DateTime.utc(2026, 11, 1, 10));
  });

  test('ReviewModel keeps the rating between 0 and 5', () {
    expect(ReviewModel.fromJson({'overall_rating': 9}).rating, 5);
    expect(ReviewModel.fromJson({}).rating, 0);
    expect(ReviewModel.fromJson({}).authorName, 'Learner');
  });

  test('CertificateModel reads the certificate fields', () {
    final c = CertificateModel.fromJson({
      'id': 'cert1',
      'certificate_number': 'AX-2026-0001',
      'course_id': 'c1',
      'course_title': 'Algebra',
      'student_name': 'Hana G',
      'issued_at': '2026-11-02T00:00:00Z',
      'status': 'revoked',
      'revocation_reason': 'Refunded',
      'verification_url': 'https://axumia.example/verify/certificate/AX-2026-0001',
      'download_url': '/api/certificates/AX-2026-0001/download',
      'unused': '',
    });
    expect(c.certificateNumber, 'AX-2026-0001');
    expect(c.courseTitle, 'Algebra');
    expect(c.isRevoked, isTrue);
    expect(c.revocationReason, 'Refunded');
    expect(c.downloadPath, '/api/certificates/AX-2026-0001/download');
    expect(CertificateModel.fromJson({'verification_url': ''}).verificationUrl, isNull);
  });
}
