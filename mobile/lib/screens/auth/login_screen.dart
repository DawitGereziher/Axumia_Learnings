import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/constants/app_colors.dart';
import '../../providers/auth_provider.dart';
import 'forgot_password_screen.dart';
import 'register_screen.dart';
import 'social_sign_in_screen.dart';
import '../../l10n/app_localizations.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _codeController = TextEditingController();
  bool _obscurePassword = true;
  bool _useRecoveryCode = false;
  /// Social sign-ins the server has switched on (only those this app offers).
  List<String> _socialProviders = const [];

  static const List<String> _appSocialProviders = ['microsoft', 'apple'];

  @override
  void initState() {
    super.initState();
    _loadSocialProviders();
  }

  Future<void> _loadSocialProviders() async {
    final enabled = await context.read<AuthProvider>().loadSocialProviders();
    if (!mounted) return;
    setState(() {
      _socialProviders = _appSocialProviders.where((p) => enabled[p] == true).toList();
    });
  }

  String _socialError(AppLocalizations l10n, String? reason) {
    switch (reason) {
      case 'oauth_no_email':
        return l10n.socialNoEmail;
      case 'oauth_email_unverified':
        return l10n.socialEmailUnverified;
      case 'account_disabled':
        return l10n.socialAccountDisabled;
      default:
        return l10n.socialSignInFailed;
    }
  }

  /// Signs in with Microsoft or Apple in a web view, then redeems the code in the app.
  Future<void> _handleSocial(String provider) async {
    final l10n = AppLocalizations.of(context);
    final auth = context.read<AuthProvider>();
    final verifier = AuthProvider.newOAuthVerifier();
    final result = await Navigator.of(context).push<SocialSignInResult>(
      MaterialPageRoute(
        builder: (_) => SocialSignInScreen(
          provider: provider,
          verifier: verifier,
          title: provider == 'apple' ? l10n.continueWithApple : l10n.continueWithMicrosoft,
        ),
      ),
    );
    if (!mounted || result == null) return;
    final code = result.code;
    if (code == null) {
      _showError(_socialError(l10n, result.error));
      return;
    }
    final ok = await auth.completeSocialSignIn(code, verifier);
    if (!ok && !auth.mfaPending && mounted) {
      _showError(_socialError(l10n, null));
    }
  }

  Widget _buildSocialButtons(AppLocalizations l10n, bool isLoading) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 24),
        Row(
          children: [
            const Expanded(child: Divider(color: AppColors.cardBorder)),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Text(
                l10n.orContinueWith,
                style: const TextStyle(color: AppColors.textMuted, fontSize: 12),
              ),
            ),
            const Expanded(child: Divider(color: AppColors.cardBorder)),
          ],
        ),
        const SizedBox(height: 16),
        for (final provider in _socialProviders)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: OutlinedButton.icon(
              key: ValueKey('social-$provider'),
              onPressed: isLoading ? null : () => _handleSocial(provider),
              icon: provider == 'apple'
                  ? const Icon(Icons.apple, size: 20, color: AppColors.textPrimary)
                  : const _MicrosoftLogo(),
              label: Text(provider == 'apple' ? l10n.continueWithApple : l10n.continueWithMicrosoft),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.textPrimary,
                side: const BorderSide(color: AppColors.cardBorder),
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
            ),
          ),
      ],
    );
  }

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    _codeController.dispose();
    super.dispose();
  }

  void _showError(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message), backgroundColor: AppColors.error),
    );
  }

  Future<void> _handleVerify() async {
    final value = _codeController.text.trim();
    if (value.isEmpty) {
      final l10n = AppLocalizations.of(context);
      _showError(_useRecoveryCode ? l10n.mfaEnterRecovery : l10n.mfaEnterCode);
      return;
    }
    final auth = context.read<AuthProvider>();
    final ok = _useRecoveryCode
        ? await auth.verifyMfa(recoveryCode: value)
        : await auth.verifyMfa(code: value);
    if (!ok && mounted && auth.errorMessage != null) {
      _codeController.clear();
      _showError(auth.errorMessage!);
    }
  }

  /// Second step for accounts with two-step verification.
  Widget _buildCodeStep(BuildContext context, bool isLoading) {
    final auth = context.read<AuthProvider>();
    final l10n = AppLocalizations.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          _useRecoveryCode ? l10n.mfaRecoveryTitle : l10n.mfaCodeTitle,
          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: AppColors.textSecondary),
        ),
        const SizedBox(height: 8),
        Text(
          _useRecoveryCode ? l10n.mfaRecoveryHelp : l10n.mfaCodeHelp,
          style: TextStyle(fontSize: 13, color: AppColors.textMuted),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _codeController,
          autofocus: true,
          keyboardType: _useRecoveryCode ? TextInputType.text : TextInputType.number,
          autofillHints: const [AutofillHints.oneTimeCode],
          maxLength: _useRecoveryCode ? 20 : 7,
          decoration: InputDecoration(
            hintText: _useRecoveryCode ? 'xxxx-xxxx' : '123456',
            counterText: '',
            prefixIcon: const Icon(Icons.verified_user_outlined, color: AppColors.textMuted, size: 20),
          ),
          onSubmitted: (_) => _handleVerify(),
        ),
        const SizedBox(height: 20),
        ElevatedButton(
          onPressed: isLoading ? null : _handleVerify,
          child: isLoading
              ? const SizedBox(
                  height: 20,
                  width: 20,
                  child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                )
              : Text(l10n.mfaVerify),
        ),
        const SizedBox(height: 8),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            TextButton(
              onPressed: () => setState(() {
                _useRecoveryCode = !_useRecoveryCode;
                _codeController.clear();
              }),
              child: Text(_useRecoveryCode ? l10n.mfaUseAuthenticator : l10n.mfaUseRecovery),
            ),
            TextButton(
              onPressed: () {
                _codeController.clear();
                setState(() => _useRecoveryCode = false);
                auth.cancelMfa();
              },
              child: Text(l10n.startOver),
            ),
          ],
        ),
      ],
    );
  }

  Future<void> _handleLogin() async {
    final email = _emailController.text.trim();
    final password = _passwordController.text;

    if (email.isEmpty || password.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(AppLocalizations.of(context).fillEmailAndPassword)),
      );
      return;
    }

    final auth = context.read<AuthProvider>();
    final success = await auth.login(email, password);

    if (!success && !auth.mfaPending && mounted && auth.errorMessage != null) {
      _showError(auth.errorMessage!);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final isLoading = auth.isBusy;
    final l10n = AppLocalizations.of(context);

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Logo / Brand Icon
                Center(
                  child: Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        colors: [AppColors.primary, AppColors.primaryLight],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      ),
                      borderRadius: BorderRadius.circular(18),
                      boxShadow: [
                        BoxShadow(
                          color: AppColors.primary.withOpacity(0.35),
                          blurRadius: 20,
                          offset: const Offset(0, 8),
                        ),
                      ],
                    ),
                    child: const Icon(
                      Icons.school_rounded,
                      size: 34,
                      color: Colors.white,
                    ),
                  ),
                ),
                const SizedBox(height: 24),

                // Title
                Text(
                  l10n.loginTitle,
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.displayLarge?.copyWith(
                        fontSize: 28,
                        fontWeight: FontWeight.w800,
                      ),
                ),
                const SizedBox(height: 8),
                Text(
                  l10n.loginSubtitle,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: AppColors.textMuted,
                    fontSize: 14,
                  ),
                ),
                const SizedBox(height: 36),

                if (auth.mfaPending)
                  _buildCodeStep(context, isLoading)
                else
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                    // Email Field
                    Text(
                      l10n.emailLabel,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: AppColors.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _emailController,
                      keyboardType: TextInputType.emailAddress,
                      autocorrect: false,
                      decoration: InputDecoration(
                        hintText: l10n.emailHint,
                        prefixIcon: const Icon(Icons.email_outlined, color: AppColors.textMuted, size: 20),
                      ),
                    ),
                    const SizedBox(height: 20),

                    // Password Field
                    Text(
                      l10n.passwordLabel,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: AppColors.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _passwordController,
                      obscureText: _obscurePassword,
                      decoration: InputDecoration(
                        hintText: l10n.passwordHint,
                        prefixIcon: const Icon(Icons.lock_outline_rounded, color: AppColors.textMuted, size: 20),
                        suffixIcon: IconButton(
                          tooltip: _obscurePassword ? l10n.showPassword : l10n.hidePassword,
                          icon: Icon(
                            _obscurePassword ? Icons.visibility_off_outlined : Icons.visibility_outlined,
                            color: AppColors.textMuted,
                            size: 20,
                          ),
                          onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                        ),
                      ),
                    ),
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        onPressed: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => ForgotPasswordScreen(initialEmail: _emailController.text),
                          ),
                        ),
                        child: Text(l10n.forgotPassword),
                      ),
                    ),
                    const SizedBox(height: 12),

                    // Submit Button
                    ElevatedButton(
                      onPressed: isLoading ? null : _handleLogin,
                      child: isLoading
                          ? const SizedBox(
                              height: 20,
                              width: 20,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                            )
                          : Text(l10n.signIn),
                    ),
                    if (_socialProviders.isNotEmpty) _buildSocialButtons(l10n, isLoading),
                    ],
                  ),
                const SizedBox(height: 24),

                // Link to Register
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      l10n.noAccount,
                      style: TextStyle(color: AppColors.textMuted, fontSize: 14),
                    ),
                    GestureDetector(
                      onTap: () {
                        Navigator.of(context).push(
                          MaterialPageRoute(builder: (_) => const RegisterScreen()),
                        );
                      },
                      child: Text(
                        l10n.createAccount,
                        style: TextStyle(
                          color: AppColors.primaryLight,
                          fontWeight: FontWeight.w700,
                          fontSize: 14,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Microsoft's four squares, drawn so no image asset is needed.
class _MicrosoftLogo extends StatelessWidget {
  const _MicrosoftLogo();

  @override
  Widget build(BuildContext context) {
    Widget square(Color color) => Container(width: 8, height: 8, color: color);
    return SizedBox(
      width: 18,
      height: 18,
      child: Column(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [square(const Color(0xFFF25022)), square(const Color(0xFF7FBA00))],
          ),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [square(const Color(0xFF00A4EF)), square(const Color(0xFFFFB900))],
          ),
        ],
      ),
    );
  }
}
