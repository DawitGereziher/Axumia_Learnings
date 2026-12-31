import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../providers/auth_provider.dart';
import '../account/account_gate.dart';
import '../account/change_password_screen.dart';
import '../account/edit_profile_screen.dart';
import '../learning/certificates_screen.dart';
import '../messages/messages_screen.dart';
import '../course/wishlist_screen.dart';
import '../gamification/leaderboard_screen.dart';
import '../instructor/instructor_earnings_screen.dart';
import '../../l10n/app_localizations.dart';
import 'notifications_screen.dart';
import 'privacy_screen.dart';

class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final user = auth.user;
    final l10n = AppLocalizations.of(context);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Account Profile'),
        actions: [
          IconButton(
            tooltip: l10n.notificationsTitle,
            icon: const Icon(Icons.notifications_outlined),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => const NotificationsScreen()),
            ),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        child: Column(
          children: [
            // User Header Card
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.cardBorder),
              ),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 32,
                    backgroundColor: AppColors.primary,
                    child: Text(
                      (user?.fullName.isNotEmpty == true ? user!.fullName[0] : 'U').toUpperCase(),
                      style: const TextStyle(fontSize: 26, fontWeight: FontWeight.bold, color: Colors.white),
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          user?.fullName ?? 'AXumia User',
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18, color: AppColors.textPrimary),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          user?.email ?? '',
                          style: const TextStyle(color: AppColors.textMuted, fontSize: 13),
                        ),
                        const SizedBox(height: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          decoration: BoxDecoration(
                            color: AppColors.primary.withOpacity(0.15),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            (user?.role ?? 'STUDENT').toUpperCase(),
                            style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: AppColors.primaryLight),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),

            // Instructor Portal Section
            if (user?.isInstructor == true) ...[
              const Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: EdgeInsets.only(left: 4, bottom: 8),
                  child: Text(
                    'INSTRUCTOR PORTAL',
                    style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.primaryLight, letterSpacing: 0.8),
                  ),
                ),
              ),
              _SettingsTile(
                icon: Icons.account_balance_wallet_rounded,
                title: 'Instructor Earnings & Ledger',
                subtitle: 'Manage revenue, ledger & request payouts',
                trailingColor: AppColors.accentGreen,
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const InstructorEarningsScreen()),
                  );
                },
              ),
              _SettingsTile(
                icon: Icons.verified_user_rounded,
                title: 'KYC & Tutor Verification',
                subtitle: _kycLabel(l10n, user?.instructorProfile?.kycStatus),
                trailingColor: user?.instructorProfile?.kycStatus == 'approved' ? AppColors.accentGreen : AppColors.accentAmber,
                onTap: () => _showKyc(context),
              ),
              const SizedBox(height: 16),
            ],

            // General Settings & Navigation Tiles
            const Align(
              alignment: Alignment.centerLeft,
              child: Padding(
                padding: EdgeInsets.only(left: 4, bottom: 8),
                child: Text(
                  'PREFERENCES & SECURITY',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.textMuted, letterSpacing: 0.8),
                ),
              ),
            ),
            _SettingsTile(
              icon: Icons.person_outline_rounded,
              title: l10n.editName,
              subtitle: user?.fullName ?? '',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const EditProfileScreen()),
              ),
            ),
            _SettingsTile(
              icon: Icons.language_rounded,
              title: l10n.appLanguage,
              subtitle: _languageName(l10n, user?.locale),
              onTap: () => _showLanguagePicker(context),
            ),
            _SettingsTile(
              icon: Icons.mark_email_read_outlined,
              title: l10n.verifyEmailTitle,
              subtitle: user?.isEmailVerified == true ? l10n.emailVerified : l10n.emailNotVerified,
              trailingColor: user?.isEmailVerified == true ? AppColors.accentGreen : AppColors.accentAmber,
              onTap: () => AccountGate.openVerifyEmail(),
            ),
            _SettingsTile(
              icon: Icons.password_rounded,
              title: l10n.changePassword,
              subtitle: l10n.changePasswordHelp,
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const ChangePasswordScreen()),
              ),
            ),
            _SettingsTile(
              icon: Icons.privacy_tip_outlined,
              title: l10n.privacyTitle,
              subtitle: l10n.privacySubtitle,
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const PrivacyScreen()),
                );
              },
            ),
            _SettingsTile(
              icon: Icons.notifications_outlined,
              title: l10n.notificationsTitle,
              subtitle: l10n.notificationsHelp,
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const NotificationsScreen()),
              ),
            ),
            _SettingsTile(
              icon: Icons.forum_outlined,
              title: l10n.messagesTitle,
              subtitle: l10n.messagesHelp,
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const MessagesScreen()),
              ),
            ),
            _SettingsTile(
              icon: Icons.workspace_premium_outlined,
              title: l10n.myCertificates,
              subtitle: l10n.myCertificatesHelp,
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const CertificatesScreen()),
              ),
            ),
            _SettingsTile(
              icon: Icons.favorite_border_rounded,
              title: 'Saved Courses (Wishlist)',
              subtitle: 'Courses bookmarked for later',
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const WishlistScreen()),
                );
              },
            ),
            _SettingsTile(
              icon: Icons.emoji_events_outlined,
              title: 'XP Leaderboard & Badges',
              subtitle: 'View learner rankings, streaks and badges',
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const LeaderboardScreen()),
                );
              },
            ),
            const SizedBox(height: 16),

            _SettingsTile(
              icon: Icons.info_outline_rounded,
              title: l10n.aboutApp,
              subtitle: l10n.appVersion.replaceAll('{version}', _appVersion),
              onTap: () => showAboutDialog(
                context: context,
                applicationName: l10n.appTitle,
                applicationVersion: _appVersion,
                applicationLegalese: l10n.aboutLegalese,
              ),
            ),
            const SizedBox(height: 32),

            // Logout Button
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                onPressed: () {
                  showDialog(
                    context: context,
                    builder: (ctx) => AlertDialog(
                      backgroundColor: AppColors.surface,
                      title: const Text('Sign Out'),
                      content: const Text('Are you sure you want to sign out from AXumia?'),
                      actions: [
                        TextButton(
                          onPressed: () => Navigator.pop(ctx),
                          child: const Text('Cancel', style: TextStyle(color: AppColors.textMuted)),
                        ),
                        ElevatedButton(
                          onPressed: () {
                            Navigator.pop(ctx);
                            context.read<AuthProvider>().logout();
                          },
                          style: ElevatedButton.styleFrom(backgroundColor: AppColors.error),
                          child: const Text('Sign Out'),
                        ),
                      ],
                    ),
                  );
                },
                icon: const Icon(Icons.logout_rounded, color: AppColors.error, size: 18),
                label: const Text('Sign Out', style: TextStyle(color: AppColors.error, fontWeight: FontWeight.bold)),
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(color: AppColors.error),
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Shown in About; matches the version in pubspec.yaml.
const String _appVersion = '1.0.0';

String _languageName(AppLocalizations l10n, String? locale) {
  switch (locale?.split(RegExp('[-_]')).first) {
    case 'en':
      return 'English';
    case 'am':
      return 'አማርኛ';
    case null:
    case '':
      return l10n.followDevice;
    default:
      return locale!;
  }
}

String _kycLabel(AppLocalizations l10n, String? status) {
  switch (status) {
    case 'approved':
      return l10n.kycApproved;
    case 'submitted':
      return l10n.kycPending;
    case 'rejected':
      return l10n.kycRejected;
    default:
      return l10n.kycNotStarted;
  }
}

Future<void> _showLanguagePicker(BuildContext context) async {
  final l10n = AppLocalizations.of(context);
  final auth = context.read<AuthProvider>();
  final messenger = ScaffoldMessenger.of(context);
  final current = auth.user?.locale;
  // '' stands for "follow the device" (null on the server).
  final picked = await showModalBottomSheet<String>(
    context: context,
    backgroundColor: AppColors.surface,
    builder: (ctx) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final option in const ['', 'en', 'am'])
            ListTile(
              title: Text(_languageName(l10n, option.isEmpty ? null : option)),
              trailing: (current ?? '') == option
                  ? const Icon(Icons.check_rounded, color: AppColors.primaryLight)
                  : null,
              onTap: () => Navigator.of(ctx).pop(option),
            ),
        ],
      ),
    ),
  );
  if (picked == null || picked == (current ?? '')) return;
  final error = await auth.updateLocale(picked.isEmpty ? null : picked);
  if (error != null) {
    messenger.showSnackBar(SnackBar(content: Text(error), backgroundColor: AppColors.error));
  }
}

Future<void> _showKyc(BuildContext context) async {
  final l10n = AppLocalizations.of(context);
  final res = await ApiClient.get(ApiConstants.myKyc);
  if (!context.mounted) return;
  final data = res.isSuccess && res.data is Map ? res.data as Map : null;
  final status = data?['status']?.toString();
  final reason = data?['rejection_reason']?.toString();
  await showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      backgroundColor: AppColors.surface,
      title: const Text('KYC & Tutor Verification'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(data == null ? (res.errorMessage ?? l10n.genericError) : _kycLabel(l10n, status),
              style: const TextStyle(fontWeight: FontWeight.w700)),
          if (reason != null && reason.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(reason, style: const TextStyle(color: AppColors.textSecondary)),
          ],
          const SizedBox(height: 12),
          Text(l10n.kycOnWeb, style: const TextStyle(color: AppColors.textMuted, fontSize: 12)),
        ],
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(ctx).pop(), child: Text(l10n.close)),
        TextButton(
          onPressed: () {
            Navigator.of(ctx).pop();
            launchUrl(Uri.parse('${ApiConstants.webBaseUrl}/settings/instructor'),
                mode: LaunchMode.externalApplication);
          },
          child: Text(l10n.openOnWeb),
        ),
      ],
    ),
  );
}

class _SettingsTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final Color? trailingColor;
  final VoidCallback onTap;

  const _SettingsTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    this.trailingColor,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.cardBorder),
      ),
      child: ListTile(
        leading: Icon(icon, color: AppColors.primaryLight, size: 22),
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
        subtitle: Text(
          subtitle,
          style: TextStyle(fontSize: 12, color: trailingColor ?? AppColors.textMuted),
        ),
        trailing: const Icon(Icons.chevron_right_rounded, color: AppColors.textMuted, size: 20),
        onTap: onTap,
      ),
    );
  }
}
