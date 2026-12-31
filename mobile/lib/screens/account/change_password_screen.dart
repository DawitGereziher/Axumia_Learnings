import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/constants/app_colors.dart';
import '../../l10n/app_localizations.dart';
import '../../providers/auth_provider.dart';

/// Changes the password (PATCH /auth/change-password). Other devices are signed out.
class ChangePasswordScreen extends StatefulWidget {
  const ChangePasswordScreen({super.key});

  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  final _current = TextEditingController();
  final _next = TextEditingController();
  final _repeat = TextEditingController();
  bool _busy = false;
  bool _obscure = true;

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    _repeat.dispose();
    super.dispose();
  }

  void _error(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message), backgroundColor: AppColors.error),
    );
  }

  Future<void> _submit() async {
    final l10n = AppLocalizations.of(context);
    if (_current.text.isEmpty || _next.text.isEmpty) {
      _error(l10n.fillAllFields);
      return;
    }
    if (_next.text.length < 8) {
      _error(l10n.passwordTooShort);
      return;
    }
    if (_next.text != _repeat.text) {
      _error(l10n.passwordsDoNotMatch);
      return;
    }
    setState(() => _busy = true);
    final error = await context.read<AuthProvider>().changePassword(_current.text, _next.text);
    if (!mounted) return;
    setState(() => _busy = false);
    if (error != null) {
      _error(error);
      return;
    }
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(l10n.passwordChanged), backgroundColor: AppColors.success),
    );
    Navigator.of(context).pop();
  }

  Widget _field(TextEditingController c, String label) => Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: TextField(
          controller: c,
          obscureText: _obscure,
          decoration: InputDecoration(
            labelText: label,
            prefixIcon: const Icon(Icons.lock_outline_rounded),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.changePassword),
        actions: [
          IconButton(
            tooltip: _obscure ? l10n.showPassword : l10n.hidePassword,
            icon: Icon(_obscure ? Icons.visibility_off_outlined : Icons.visibility_outlined),
            onPressed: () => setState(() => _obscure = !_obscure),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            _field(_current, l10n.currentPassword),
            _field(_next, l10n.newPassword),
            _field(_repeat, l10n.repeatNewPassword),
            Text(l10n.passwordMinHint, style: const TextStyle(color: AppColors.textMuted, fontSize: 12)),
            const SizedBox(height: 20),
            ElevatedButton(
              onPressed: _busy ? null : _submit,
              child: _busy
                  ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : Text(l10n.save),
            ),
          ],
        ),
      ),
    );
  }
}
