import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/constants/app_colors.dart';
import '../../l10n/app_localizations.dart';
import '../../providers/auth_provider.dart';

/// Confirms the account's email address with the code from the verification mail.
class VerifyEmailScreen extends StatefulWidget {
  const VerifyEmailScreen({super.key});

  @override
  State<VerifyEmailScreen> createState() => _VerifyEmailScreenState();
}

class _VerifyEmailScreenState extends State<VerifyEmailScreen> {
  final _codeController = TextEditingController();
  bool _busy = false;
  bool _resending = false;

  @override
  void dispose() {
    _codeController.dispose();
    super.dispose();
  }

  void _show(String message, {bool error = false}) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: error ? AppColors.error : AppColors.success,
      ),
    );
  }

  Future<void> _verify() async {
    final l10n = AppLocalizations.of(context);
    final code = _codeController.text.trim();
    if (code.isEmpty) {
      _show(l10n.verifyEmailEnterCode, error: true);
      return;
    }
    setState(() => _busy = true);
    final error = await context.read<AuthProvider>().verifyEmail(code);
    if (!mounted) return;
    setState(() => _busy = false);
    if (error != null) {
      _show(error, error: true);
      return;
    }
    _show(l10n.verifyEmailDone);
    Navigator.of(context).pop();
  }

  Future<void> _resend() async {
    final l10n = AppLocalizations.of(context);
    setState(() => _resending = true);
    final auth = context.read<AuthProvider>();
    final error = await auth.resendVerification();
    if (!mounted) return;
    setState(() => _resending = false);
    if (error == null) {
      _show(l10n.verifyEmailCodeSent);
    } else if (auth.user?.isEmailVerified == true) {
      _show(l10n.verifyEmailDone);
      Navigator.of(context).pop();
    } else {
      _show(error, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final user = context.watch<AuthProvider>().user;
    final verified = user?.isEmailVerified == true;

    return Scaffold(
      appBar: AppBar(title: Text(l10n.verifyEmailTitle)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const Icon(Icons.mark_email_unread_outlined, size: 56, color: AppColors.primaryLight),
            const SizedBox(height: 16),
            Text(
              verified ? l10n.verifyEmailDone : l10n.verifyEmailHelp.replaceAll('{email}', user?.email ?? ''),
              textAlign: TextAlign.center,
              style: const TextStyle(color: AppColors.textSecondary, height: 1.5),
            ),
            if (!verified) ...[
              const SizedBox(height: 24),
              TextField(
                controller: _codeController,
                keyboardType: TextInputType.text,
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => _busy ? null : _verify(),
                decoration: InputDecoration(
                  labelText: l10n.verifyEmailCodeLabel,
                  prefixIcon: const Icon(Icons.pin_outlined),
                ),
              ),
              const SizedBox(height: 16),
              ElevatedButton(
                onPressed: _busy ? null : _verify,
                child: _busy
                    ? const SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                      )
                    : Text(l10n.verifyEmailSubmit),
              ),
              const SizedBox(height: 8),
              TextButton(
                onPressed: _resending ? null : _resend,
                child: Text(_resending ? l10n.sending : l10n.verifyEmailResend),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
