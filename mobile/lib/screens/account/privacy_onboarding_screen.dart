import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';
import '../../providers/auth_provider.dart';

/// Date of birth, the current terms and the marketing choice for an account that has not
/// given them yet (POST /api/privacy/onboarding). Asks only for what the status says is missing.
class PrivacyOnboardingScreen extends StatefulWidget {
  const PrivacyOnboardingScreen({super.key});

  @override
  State<PrivacyOnboardingScreen> createState() => _PrivacyOnboardingScreenState();
}

class _PrivacyOnboardingScreenState extends State<PrivacyOnboardingScreen> {
  Map<String, dynamic>? _status;
  String? _loadError;
  bool _loading = true;
  bool _busy = false;
  DateTime? _birthDate;
  bool _acceptTerms = false;
  bool _marketing = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    final res = await ApiClient.get(ApiConstants.privacyStatus);
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.isSuccess && res.data is Map) {
        _status = Map<String, dynamic>.from(res.data as Map);
        _marketing = _status!['marketing_email'] == true;
      } else {
        _loadError = res.errorMessage;
      }
    });
  }

  bool get _needsAge => _status?['needs_age'] == true;
  bool get _needsTerms => _status?['needs_terms'] == true;

  /// Formats a date as the API expects it (YYYY-MM-DD).
  static String isoDate(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  Future<void> _pickBirthDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _birthDate ?? DateTime(now.year - 18, now.month, now.day),
      firstDate: DateTime(now.year - 120),
      lastDate: now,
    );
    if (picked != null && mounted) setState(() => _birthDate = picked);
  }

  void _show(String message, {bool error = false}) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message), backgroundColor: error ? AppColors.error : AppColors.success),
    );
  }

  Future<void> _submit() async {
    final l10n = AppLocalizations.of(context);
    if (_needsAge && _birthDate == null) {
      _show(l10n.birthDateRequired, error: true);
      return;
    }
    if (_needsTerms && !_acceptTerms) {
      _show(l10n.termsRequired, error: true);
      return;
    }
    setState(() => _busy = true);
    final res = await ApiClient.post(ApiConstants.privacyOnboarding, body: {
      if (_needsAge && _birthDate != null) 'birth_date': isoDate(_birthDate!),
      if (_needsTerms) 'accept_terms': _acceptTerms,
      'marketing_email': _marketing,
    });
    if (!mounted) return;
    setState(() => _busy = false);

    if (res.code == 'TOO_YOUNG') {
      // The server closed the account.
      final auth = context.read<AuthProvider>();
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          content: Text(l10n.tooYoung),
          actions: [TextButton(onPressed: () => Navigator.of(ctx).pop(), child: Text(l10n.ok))],
        ),
      );
      await auth.forgetSession();
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
      return;
    }
    if (!res.isSuccess) {
      _show(res.errorMessage ?? l10n.genericError, error: true);
      return;
    }
    final status = res.data is Map ? res.data as Map : const {};
    if (status['needs_guardian'] == true) {
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(l10n.guardianNeededTitle),
          content: Text(l10n.guardianNeededBody),
          actions: [TextButton(onPressed: () => Navigator.of(ctx).pop(), child: Text(l10n.ok))],
        ),
      );
      if (!mounted) return;
    } else {
      _show(l10n.privacyOnboardingSaved);
    }
    Navigator.of(context).pop(true);
  }

  Future<void> _open(String path) async {
    await launchUrl(Uri.parse('${ApiConstants.webBaseUrl}$path'), mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final localizations = MaterialLocalizations.of(context);

    Widget body;
    if (_loading) {
      body = const Center(child: CircularProgressIndicator(color: AppColors.primary));
    } else if (_status == null) {
      body = Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(_loadError ?? l10n.genericError, textAlign: TextAlign.center),
              const SizedBox(height: 12),
              OutlinedButton(onPressed: _load, child: Text(l10n.refresh)),
            ],
          ),
        ),
      );
    } else {
      body = ListView(
        padding: const EdgeInsets.all(24),
        children: [
          Text(l10n.privacyOnboardingHelp, style: const TextStyle(color: AppColors.textSecondary, height: 1.5)),
          const SizedBox(height: 20),
          if (_needsAge) ...[
            Text(l10n.birthDateLabel, style: const TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: _pickBirthDate,
              icon: const Icon(Icons.cake_outlined),
              label: Text(_birthDate == null ? l10n.birthDateHint : localizations.formatMediumDate(_birthDate!)),
            ),
            const SizedBox(height: 6),
            Text(l10n.birthDateWhy, style: const TextStyle(color: AppColors.textMuted, fontSize: 12)),
            const SizedBox(height: 16),
          ],
          if (_needsTerms) ...[
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: _acceptTerms,
              onChanged: (v) => setState(() => _acceptTerms = v ?? false),
              title: Text(l10n.acceptTermsLabel),
              controlAffinity: ListTileControlAffinity.leading,
            ),
            Wrap(
              spacing: 8,
              children: [
                TextButton(onPressed: () => _open('/terms'), child: Text(l10n.readTerms)),
                TextButton(onPressed: () => _open('/privacy'), child: Text(l10n.readPrivacy)),
              ],
            ),
            const SizedBox(height: 8),
          ],
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _marketing,
            onChanged: (v) => setState(() => _marketing = v),
            title: Text(l10n.marketingOptInLabel),
          ),
          const SizedBox(height: 24),
          ElevatedButton(
            onPressed: _busy ? null : _submit,
            child: _busy
                ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : Text(l10n.save),
          ),
        ],
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text(l10n.privacyOnboardingTitle)),
      body: SafeArea(child: body),
    );
  }
}
