import 'package:flutter_test/flutter_test.dart';
import 'package:axumia_learning/models/certificate_model.dart';

void main() {
  Map<String, dynamic> cert(String? linkedin) => {
        'id': 'c1',
        'certificate_number': 'AXM-1',
        'course_id': 'k1',
        'course_title': 'Course',
        'student_name': 'Abebe',
        'status': 'valid',
        'linkedin_url': linkedin,
      };

  test('keeps the LinkedIn link the server gives', () {
    final url = 'https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&certId=AXM-1';
    expect(CertificateModel.fromJson(cert(url)).linkedInUrl, url);
  });

  test('ignores any other address', () {
    expect(CertificateModel.fromJson(cert('https://evil.example/add')).linkedInUrl, isNull);
    expect(CertificateModel.fromJson(cert(null)).linkedInUrl, isNull);
  });
}
