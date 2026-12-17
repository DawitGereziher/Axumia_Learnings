import 'package:flutter/material.dart';
import '../../core/network/api_client.dart';
import 'privacy_onboarding_screen.dart';
import 'verify_email_screen.dart';

/// The app's root navigator, so screens can open from outside the widget tree
/// (e.g. when a request is refused until the account does something first).
final GlobalKey<NavigatorState> appNavigatorKey = GlobalKey<NavigatorState>();

/// Opens the screen an account needs when the API refuses a request with
/// EMAIL_NOT_VERIFIED or PRIVACY_ONBOARDING_REQUIRED. Only one such screen opens at a time.
class AccountGate {
  AccountGate._();

  static bool _isOpen = false;

  static void install() {
    ApiClient.onAccountActionRequired = handle;
  }

  static void handle(String code) {
    switch (code) {
      case 'EMAIL_NOT_VERIFIED':
        openVerifyEmail();
        break;
      case 'PRIVACY_ONBOARDING_REQUIRED':
        openPrivacyOnboarding();
        break;
    }
  }

  static Future<void> openVerifyEmail() => _push(const VerifyEmailScreen());

  static Future<void> openPrivacyOnboarding() =>
      _push(const PrivacyOnboardingScreen());

  static Future<void> _push(Widget screen) async {
    final navigator = appNavigatorKey.currentState;
    if (_isOpen || navigator == null) return;
    _isOpen = true;
    try {
      await navigator.push(MaterialPageRoute<void>(builder: (_) => screen));
    } finally {
      _isOpen = false;
    }
  }
}
