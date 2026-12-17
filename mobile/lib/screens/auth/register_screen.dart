import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../providers/auth_provider.dart';
import '../account/account_gate.dart';
import '../../l10n/app_localizations.dart';

class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _firstNameController = TextEditingController();
  final _lastNameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  String _selectedRole = 'student';
  bool _obscurePassword = true;
  DateTime? _birthDate;
  bool _acceptTerms = false;
  bool _marketingOptIn = false;

  String get _birthDateIso => _birthDate == null
      ? ''
      : '${_birthDate!.year.toString().padLeft(4, '0')}-${_birthDate!.month.toString().padLeft(2, '0')}-${_birthDate!.day.toString().padLeft(2, '0')}';

  Future<void> _pickBirthDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _birthDate ?? DateTime(now.year - 18, now.month, now.day),
      firstDate: DateTime(now.year - 110),
      lastDate: now,
      helpText: AppLocalizations.of(context).birthDateLabel,
    );
    if (picked != null) setState(() => _birthDate = picked);
  }

  Future<void> _openWeb(String path) async {
    await launchUrl(Uri.parse('${ApiConstants.webBaseUrl}$path'), mode: LaunchMode.externalApplication);
  }

  @override
  void dispose() {
    _firstNameController.dispose();
    _lastNameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _handleRegister() async {
    final first = _firstNameController.text.trim();
    final last = _lastNameController.text.trim();
    final email = _emailController.text.trim();
    final pass = _passwordController.text;

    if (first.isEmpty || last.isEmpty || email.isEmpty || pass.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please fill in all fields')),
      );
      return;
    }

    if (pass.length < 8) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(AppLocalizations.of(context).passwordTooShort)),
      );
      return;
    }

    final l10n = AppLocalizations.of(context);
    if (_birthDate == null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(l10n.birthDateRequired)));
      return;
    }
    if (!_acceptTerms) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(l10n.termsRequired)));
      return;
    }

    final auth = context.read<AuthProvider>();
    final success = await auth.register(
      email: email,
      password: pass,
      firstName: first,
      lastName: last,
      birthDate: _birthDateIso,
      acceptTerms: _acceptTerms,
      marketingOptIn: _marketingOptIn,
      role: _selectedRole,
    );

    if (success && mounted) {
      if (auth.needsGuardian) {
        await showDialog<void>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text(l10n.guardianNeededTitle),
            content: Text(l10n.guardianNeededBody),
            actions: [TextButton(onPressed: () => Navigator.of(ctx).pop(), child: Text(l10n.ok))],
          ),
        );
        if (!mounted) return;
      }
      Navigator.of(context).pop(); // Back to main wrapper which will route to MainNav
      // New accounts confirm their email address with the code the server mailed.
      if (auth.user?.isEmailVerified != true) AccountGate.openVerifyEmail();
    } else if (mounted && auth.errorMessage != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(auth.errorCode == 'TOO_YOUNG' ? l10n.tooYoung : auth.errorMessage!),
          backgroundColor: AppColors.error,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final isLoading = auth.isBusy;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Create Account'),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Join AXumia',
                style: Theme.of(context).textTheme.displayLarge?.copyWith(
                      fontSize: 26,
                      fontWeight: FontWeight.w800,
                    ),
              ),
              const SizedBox(height: 6),
              Text(
                'Start learning or sharing your expertise with students worldwide.',
                style: TextStyle(color: AppColors.textMuted, fontSize: 14),
              ),
              const SizedBox(height: 28),

              // Role Selector Chips
              Row(
                children: [
                  Expanded(
                    child: _RoleCard(
                      title: 'Student',
                      subtitle: 'Learn skills',
                      icon: Icons.school_outlined,
                      isSelected: _selectedRole == 'student',
                      onTap: () => setState(() => _selectedRole = 'student'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: _RoleCard(
                      title: 'Instructor',
                      subtitle: 'Teach & earn',
                      icon: Icons.co_present_outlined,
                      isSelected: _selectedRole == 'instructor',
                      onTap: () => setState(() => _selectedRole = 'instructor'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 24),

              // First & Last Name
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('First Name', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.textSecondary)),
                        const SizedBox(height: 6),
                        TextField(controller: _firstNameController, decoration: const InputDecoration(hintText: 'First name')),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Last Name', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.textSecondary)),
                        const SizedBox(height: 6),
                        TextField(controller: _lastNameController, decoration: const InputDecoration(hintText: 'Last name')),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),

              // Email
              Text('Email Address', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.textSecondary)),
              const SizedBox(height: 6),
              TextField(
                controller: _emailController,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(hintText: 'name@example.com', prefixIcon: Icon(Icons.email_outlined, size: 20)),
              ),
              const SizedBox(height: 16),

              // Password
              Text('Password', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.textSecondary)),
              const SizedBox(height: 6),
              TextField(
                controller: _passwordController,
                obscureText: _obscurePassword,
                decoration: InputDecoration(
                  hintText: AppLocalizations.of(context).passwordMinHint,
                  prefixIcon: const Icon(Icons.lock_outline_rounded, size: 20),
                  suffixIcon: IconButton(
                    tooltip: _obscurePassword ? AppLocalizations.of(context).showPassword : AppLocalizations.of(context).hidePassword,
                    icon: Icon(_obscurePassword ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 20),
                    onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                  ),
                ),
              ),
              const SizedBox(height: 16),

              // Date of birth (phase 7: age check)
              Text(AppLocalizations.of(context).birthDateLabel, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.textSecondary)),
              const SizedBox(height: 6),
              OutlinedButton.icon(
                onPressed: _pickBirthDate,
                icon: const Icon(Icons.cake_outlined, size: 20),
                label: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(_birthDate == null ? AppLocalizations.of(context).birthDateHint : _birthDateIso),
                ),
              ),
              const SizedBox(height: 4),
              Text(AppLocalizations.of(context).birthDateWhy, style: TextStyle(fontSize: 11, color: AppColors.textMuted)),
              const SizedBox(height: 12),

              // Terms (required) and marketing (optional, off by default)
              CheckboxListTile(
                value: _acceptTerms,
                onChanged: (v) => setState(() => _acceptTerms = v ?? false),
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
                title: Text(AppLocalizations.of(context).acceptTermsLabel, style: const TextStyle(fontSize: 13)),
              ),
              Wrap(
                spacing: 8,
                children: [
                  TextButton(onPressed: () => _openWeb('/terms'), child: Text(AppLocalizations.of(context).readTerms)),
                  TextButton(onPressed: () => _openWeb('/privacy'), child: Text(AppLocalizations.of(context).readPrivacy)),
                ],
              ),
              CheckboxListTile(
                value: _marketingOptIn,
                onChanged: (v) => setState(() => _marketingOptIn = v ?? false),
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
                title: Text(AppLocalizations.of(context).marketingOptInLabel, style: const TextStyle(fontSize: 13)),
              ),
              const SizedBox(height: 20),

              // Submit Button
              ElevatedButton(
                onPressed: isLoading ? null : _handleRegister,
                child: isLoading
                    ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : const Text('Create Account'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _RoleCard extends StatelessWidget {
  final String title;
  final String subtitle;
  final IconData icon;
  final bool isSelected;
  final VoidCallback onTap;

  const _RoleCard({
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.isSelected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        decoration: BoxDecoration(
          color: isSelected ? AppColors.primary.withOpacity(0.12) : AppColors.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: isSelected ? AppColors.primary : AppColors.cardBorder,
            width: isSelected ? 1.5 : 1.0,
          ),
        ),
        child: Row(
          children: [
            Icon(icon, color: isSelected ? AppColors.primaryLight : AppColors.textMuted, size: 24),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: isSelected ? Colors.white : AppColors.textSecondary)),
                Text(subtitle, style: TextStyle(fontSize: 11, color: AppColors.textMuted)),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
