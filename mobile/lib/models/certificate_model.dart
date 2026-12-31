/// A certificate as GET /api/certificates lists it.
class CertificateModel {
  final String id;
  final String certificateNumber;
  final String courseId;
  final String courseTitle;
  final String studentName;
  final DateTime? issuedAt;

  /// 'valid' or 'revoked'.
  final String status;
  final String? revocationReason;

  /// The public web page where anyone can check the certificate.
  final String? verificationUrl;

  /// API path of the PDF (needs the learner's token).
  final String? downloadPath;

  /// LinkedIn's "add certification" form, filled in for this certificate; null when revoked.
  final String? linkedInUrl;

  CertificateModel({
    required this.id,
    required this.certificateNumber,
    required this.courseId,
    required this.courseTitle,
    required this.studentName,
    this.issuedAt,
    this.status = 'valid',
    this.revocationReason,
    this.verificationUrl,
    this.downloadPath,
    this.linkedInUrl,
  });

  bool get isRevoked => status == 'revoked';

  factory CertificateModel.fromJson(Map<String, dynamic> json) {
    String? text(String key) {
      final v = json[key]?.toString();
      return v == null || v.isEmpty ? null : v;
    }

    return CertificateModel(
      id: json['id']?.toString() ?? '',
      certificateNumber: json['certificate_number']?.toString() ?? '',
      courseId: json['course_id']?.toString() ?? '',
      courseTitle: json['course_title']?.toString() ?? '',
      studentName: json['student_name']?.toString() ?? '',
      issuedAt: DateTime.tryParse(json['issued_at']?.toString() ?? ''),
      status: json['status']?.toString() ?? 'valid',
      revocationReason: text('revocation_reason'),
      verificationUrl: text('verification_url'),
      downloadPath: text('download_url'),
      // Only LinkedIn's own address is opened from here
      linkedInUrl: (text('linkedin_url') ?? '').startsWith('https://www.linkedin.com/') ? text('linkedin_url') : null,
    );
  }
}
