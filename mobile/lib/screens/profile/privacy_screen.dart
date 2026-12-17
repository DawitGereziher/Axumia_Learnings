import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';
import '../../providers/auth_provider.dart';
import '../account/privacy_onboarding_screen.dart';

/// Privacy and your data (phase 7). Deleting the account works here; the age check, parent
/// consent, marketing choice and the data download open the same page on the web.
class PrivacyScreen extends StatefulWidget {
  const PrivacyScreen({super.key});

  @override
  State<PrivacyScreen> createState() => _PrivacyScreenState();
}

class _PrivacyScreenState extends State<PrivacyScreen> {
  Map<String, dynamic>? _status;
  List<Map<String, dynamic>> _blockers = [];
  bool _loading = true;
  bool _busy = false;
  bool _codeSent = false;
  final _codeController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _codeController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final results = await Future.wait([
      ApiClient.get(ApiConstants.privacyStatus),
      ApiClient.get(ApiConstants.deletionBlockers),
    ]);
    if (!mounted) return;
    setState(() {
      _status = results[0].isSuccess && results[0].data is Map ? Map<String, dynamic>.from(results[0].data as Map) : null;
      final b = results[1].isSuccess && results[1].data is Map ? (results[1].data as Map)['blockers'] : null;
      _blockers = b is List ? b.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : [];
      _loading = false;
    });
  }

  void _show(String message, {bool error = false}) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message), backgroundColor: error ? AppColors.error : null),
    );
  }

  Future<void> _openWeb() async {
    await launchUrl(Uri.parse('${ApiConstants.webBaseUrl}/account/privacy'), mode: LaunchMode.externalApplication);
  }

  Future<void> _sendCode() async {
    final l10n = AppLocalizations.of(context);
    setState(() => _busy = true);
    final res = await ApiClient.post(ApiConstants.deletion);
    if (!mounted) return;
    setState(() => _busy = false);
    if (res.isSuccess) {
      setState(() => _codeSent = true);
      _show(l10n.deleteCodeSent);
    } else {
      _show(res.errorMessage ?? l10n.genericError, error: true);
      if (res.code == 'DELETION_BLOCKED') _load();
    }
  }

  Future<void> _confirm() async {
    final l10n = AppLocalizations.of(context);
    final code = _codeController.text.trim();
    if (code.isEmpty) return;
    setState(() => _busy = true);
    final res = await ApiClient.post(ApiConstants.deletionConfirm, body: {'code': code});
    if (!mounted) return;
    setState(() => _busy = false);
    if (!res.isSuccess) {
      _show(res.errorMessage ?? l10n.genericError, error: true);
      return;
    }
    final when = res.data is Map ? (res.data as Map)['scheduled_for']?.toString() : null;
    final date = when != null && when.length >= 10 ? when.substring(0, 10) : '';
    final auth = context.read<AuthProvider>();
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(l10n.deleteScheduledShort),
        content: Text(l10n.deleteScheduled.replaceAll('{date}', date)),
        actions: [TextButton(onPressed: () => Navigator.of(ctx).pop(), child: Text(l10n.ok))],
      ),
    );
    // The server has already ended every session for this account.
    await auth.forgetSession();
    if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
  }

  Future<void> _cancelDeletion() async {
    final l10n = AppLocalizations.of(context);
    setState(() => _busy = true);
    final res = await ApiClient.delete(ApiConstants.deletion);
    if (!mounted) return;
    setState(() => _busy = false);
    _show(res.isSuccess ? l10n.deleteCancelled : (res.errorMessage ?? l10n.genericError), error: !res.isSuccess);
    if (res.isSuccess) _load();
  }

  String _statusLine(AppLocalizations l10n) {
    final s = _status;
    if (s == null) return '';
    if (s['needs_age'] == true) return l10n.privacyStatusNeedsAge;
    if (s['needs_guardian'] == true) return l10n.privacyStatusNeedsGuardian;
    return l10n.privacyStatusOk;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final scheduled = _status?['deletion_scheduled_for']?.toString();

    return Scaffold(
      appBar: AppBar(title: Text(l10n.privacyTitle)),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  if (_status != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 16),
                      child: Text(_statusLine(l10n), style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.textPrimary)),
                    ),
                  if (_status?['needs_age'] == true || _status?['needs_terms'] == true)
                    Card(
                      child: ListTile(
                        leading: const Icon(Icons.fact_check_outlined, color: AppColors.warning),
                        title: Text(l10n.privacyOnboardingTitle),
                        subtitle: Text(l10n.privacyOnboardingHelp),
                        trailing: const Icon(Icons.chevron_right_rounded),
                        onTap: () async {
                          await Navigator.of(context).push(
                            MaterialPageRoute<void>(builder: (_) => const PrivacyOnboardingScreen()),
                          );
                          if (mounted) _load();
                        },
                      ),
                    ),
                  Card(
                    child: ListTile(
                      leading: const Icon(Icons.open_in_new_rounded),
                      title: Text(l10n.privacyManageOnWeb),
                      subtitle: Text(l10n.privacyManageOnWebHelp),
                      onTap: _openWeb,
                    ),
                  ),
                  Card(
                    child: ListTile(
                      leading: const Icon(Icons.download_rounded),
                      title: Text(l10n.privacyDownloadData),
                      subtitle: Text(l10n.privacyDownloadDataHelp),
                      onTap: _openWeb,
                    ),
                  ),
                  const SizedBox(height: 24),
                  Text(l10n.deleteAccount, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: AppColors.textPrimary)),
                  const SizedBox(height: 6),
                  Text(l10n.deleteAccountHelp, style: const TextStyle(color: AppColors.textSecondary)),
                  const SizedBox(height: 12),
                  if (scheduled != null && scheduled.length >= 10) ...[
                    Text(l10n.deleteScheduled.replaceAll('{date}', scheduled.substring(0, 10)).split('.').first),
                    const SizedBox(height: 8),
                    OutlinedButton(onPressed: _busy ? null : _cancelDeletion, child: Text(l10n.deleteCancel)),
                  ] else if (_blockers.isNotEmpty) ...[
                    Text(l10n.deleteBlocked, style: const TextStyle(fontWeight: FontWeight.w700)),
                    const SizedBox(height: 6),
                    for (final b in _blockers)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Text('• ${b['message'] ?? b['code'] ?? ''}'),
                      ),
                  ] else if (!_codeSent) ...[
                    OutlinedButton(
                      onPressed: _busy ? null : _sendCode,
                      style: OutlinedButton.styleFrom(foregroundColor: AppColors.error),
                      child: Text(l10n.deleteSendCode),
                    ),
                  ] else ...[
                    TextField(
                      controller: _codeController,
                      keyboardType: TextInputType.number,
                      autofillHints: const [AutofillHints.oneTimeCode],
                      decoration: InputDecoration(labelText: l10n.deleteCodeLabel),
                    ),
                    const SizedBox(height: 12),
                    ElevatedButton(
                      onPressed: _busy ? null : _confirm,
                      style: ElevatedButton.styleFrom(backgroundColor: AppColors.error),
                      child: Text(l10n.deleteConfirm),
                    ),
                  ],
                ],
              ),
            ),
    );
  }
}
