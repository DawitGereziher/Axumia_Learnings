import 'dart:io';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';
import '../../models/certificate_model.dart';

/// The learner's certificates: open the PDF, or the public page that verifies one.
class CertificatesScreen extends StatefulWidget {
  const CertificatesScreen({super.key});

  @override
  State<CertificatesScreen> createState() => _CertificatesScreenState();
}

class _CertificatesScreenState extends State<CertificatesScreen> {
  List<CertificateModel> _items = [];
  bool _loading = true;
  String? _error;
  String? _downloading;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await ApiClient.get(ApiConstants.myCertificates);
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.isSuccess && res.data is List) {
        _items = (res.data as List)
            .whereType<Map>()
            .map((e) => CertificateModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
      } else {
        _error = res.errorMessage ?? AppLocalizations.of(context).genericError;
      }
    });
  }

  void _show(String message, {bool error = false}) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message), backgroundColor: error ? AppColors.error : null),
    );
  }

  Future<void> _openVerification(CertificateModel cert) async {
    final url = cert.verificationUrl ??
        '${ApiConstants.webBaseUrl}/verify/certificate/${Uri.encodeComponent(cert.certificateNumber)}';
    final ok = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
    if (!ok && mounted) _show(AppLocalizations.of(context).couldNotOpenLink, error: true);
  }

  /// Fetches the PDF with the learner's token, saves it and asks the phone to open it.
  /// Where no app takes the file, the public verification page opens instead.
  Future<void> _download(CertificateModel cert) async {
    final l10n = AppLocalizations.of(context);
    setState(() => _downloading = cert.id);
    final res = await ApiClient.getRaw(ApiConstants.certificateDownload(cert.certificateNumber));
    if (!mounted) return;
    if (res == null || res.statusCode != 200) {
      setState(() => _downloading = null);
      final parsed = res == null ? null : ApiClient.handleResponse(res).errorMessage;
      _show(parsed ?? l10n.genericError, error: true);
      return;
    }
    var opened = false;
    try {
      final safeName = cert.certificateNumber.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '_');
      final file = File('${Directory.systemTemp.path}/certificate-$safeName.pdf');
      await file.writeAsBytes(res.bodyBytes, flush: true);
      opened = await launchUrl(Uri.file(file.path));
    } catch (_) {
      opened = false;
    }
    if (!mounted) return;
    setState(() => _downloading = null);
    if (!opened) {
      _show(l10n.certificateOpenOnWeb);
      await _openVerification(cert);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final dates = MaterialLocalizations.of(context);

    Widget body;
    if (_loading) {
      body = const Center(child: CircularProgressIndicator(color: AppColors.primary));
    } else if (_error != null) {
      body = ListView(
        padding: const EdgeInsets.all(32),
        children: [
          Text(_error!, textAlign: TextAlign.center),
          const SizedBox(height: 12),
          Center(child: OutlinedButton(onPressed: _load, child: Text(l10n.refresh))),
        ],
      );
    } else if (_items.isEmpty) {
      body = ListView(
        padding: const EdgeInsets.all(32),
        children: [
          const Icon(Icons.workspace_premium_outlined, size: 56, color: AppColors.textMuted),
          const SizedBox(height: 12),
          Text(l10n.noCertificates, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.textSecondary)),
        ],
      );
    } else {
      body = ListView.separated(
        padding: const EdgeInsets.all(16),
        itemCount: _items.length,
        separatorBuilder: (_, __) => const SizedBox(height: 12),
        itemBuilder: (context, i) {
          final cert = _items[i];
          final busy = _downloading == cert.id;
          return Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: cert.isRevoked ? AppColors.error : AppColors.cardBorder),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(cert.courseTitle, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                const SizedBox(height: 4),
                Text(
                  [
                    cert.certificateNumber,
                    if (cert.issuedAt != null) dates.formatMediumDate(cert.issuedAt!.toLocal()),
                  ].join(' · '),
                  style: const TextStyle(color: AppColors.textMuted, fontSize: 12),
                ),
                if (cert.isRevoked) ...[
                  const SizedBox(height: 6),
                  Text(
                    cert.revocationReason == null
                        ? l10n.certificateRevoked
                        : '${l10n.certificateRevoked}: ${cert.revocationReason}',
                    style: const TextStyle(color: AppColors.error, fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                ],
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  children: [
                    OutlinedButton.icon(
                      onPressed: busy || cert.isRevoked ? null : () => _download(cert),
                      icon: busy
                          ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                          : const Icon(Icons.picture_as_pdf_outlined, size: 18),
                      label: Text(l10n.download),
                    ),
                    TextButton.icon(
                      onPressed: () => _openVerification(cert),
                      icon: const Icon(Icons.verified_outlined, size: 18),
                      label: Text(l10n.verifyCertificate),
                    ),
                  ],
                ),
              ],
            ),
          );
        },
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text(l10n.myCertificates)),
      body: RefreshIndicator(onRefresh: _load, child: body),
    );
  }
}
