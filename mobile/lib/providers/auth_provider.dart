import 'dart:convert';
import 'dart:math';
import 'package:flutter/material.dart';
import '../core/constants/api_constants.dart';
import '../core/network/api_client.dart';
import '../core/storage/token_storage.dart';
import '../models/user_model.dart';

enum AuthStatus { initial, loading, authenticated, unauthenticated }

class AuthProvider extends ChangeNotifier {
  AuthStatus _status = AuthStatus.initial;
  UserModel? _user;
  String? _errorMessage;
  bool _busy = false;
  String? _mfaToken;

  AuthStatus get status => _status;
  UserModel? get user => _user;
  String? get errorMessage => _errorMessage;
  bool get isAuthenticated => _status == AuthStatus.authenticated && _user != null;

  /// True while a sign-in or registration request is running (the sign-in screen stays visible).
  bool get isBusy => _busy;

  /// True after the password was accepted for an account with two-step verification: the sign-in
  /// screen asks for the authenticator code and calls [verifyMfa].
  bool get mfaPending => _mfaToken != null;

  AuthProvider() {
    ApiClient.onSessionExpired = _sessionExpired;
    initAuth();
  }

  void _sessionExpired() {
    _user = null;
    _status = AuthStatus.unauthenticated;
    notifyListeners();
  }

  void _setBusy(bool value) {
    _busy = value;
    notifyListeners();
  }

  /// Stores the tokens from a sign-in response and loads the profile.
  Future<bool> _completeSignIn(Map<String, dynamic> data) async {
    final accessToken = data['accessToken'];
    if (accessToken == null) return false;
    await TokenStorage.saveTokens(
      accessToken: accessToken.toString(),
      refreshToken: data['refreshToken']?.toString(),
    );
    _mfaToken = null;
    final userRes = await ApiClient.get(ApiConstants.me);
    if (userRes.isSuccess && userRes.data != null) {
      _user = UserModel.fromJson(userRes.data);
    } else if (data['user'] != null) {
      _user = UserModel.fromJson(data['user']);
    }
    if (_user != null) {
      await TokenStorage.saveCachedUser(jsonEncode(_user!.toJson()));
    }
    _status = AuthStatus.authenticated;
    return true;
  }

  /// Whether a failed profile request at start-up proves the session is gone. Only then are the
  /// stored tokens wiped; a network error or a server hiccup keeps the user signed in.
  /// A 401 after the client tried to refresh means the refresh token was refused (the client
  /// then clears storage itself, so no refresh token is left).
  @visibleForTesting
  static bool isSessionInvalid({
    required int statusCode,
    String? code,
    required bool hasRefreshToken,
  }) {
    if (code == 'ACCOUNT_DISABLED' || code == 'ACCOUNT_LOCKED') return true;
    return statusCode == 401 && !hasRefreshToken;
  }

  Future<void> initAuth() async {
    _status = AuthStatus.loading;
    notifyListeners();

    try {
      final token = await TokenStorage.getAccessToken();
      if (token == null || token.isEmpty) {
        _status = AuthStatus.unauthenticated;
        notifyListeners();
        return;
      }

      // Try fetching current user profile
      final res = await ApiClient.get(ApiConstants.me);
      if (res.isSuccess && res.data is Map) {
        _user = UserModel.fromJson(Map<String, dynamic>.from(res.data as Map));
        _status = AuthStatus.authenticated;
        await TokenStorage.saveCachedUser(jsonEncode(_user!.toJson()));
      } else {
        final refreshToken = await TokenStorage.getRefreshToken();
        final invalid = isSessionInvalid(
          statusCode: res.statusCode,
          code: res.code,
          hasRefreshToken: refreshToken != null && refreshToken.isNotEmpty,
        );
        if (invalid) {
          await TokenStorage.clear();
          _user = null;
          _status = AuthStatus.unauthenticated;
        } else {
          // Offline or the server is unwell: keep the session and show the last known profile.
          await _restoreCachedUser();
        }
      }
    } catch (_) {
      await _restoreCachedUser();
    }
    notifyListeners();
  }

  Future<void> _restoreCachedUser() async {
    try {
      final cached = await TokenStorage.getCachedUser();
      if (cached != null && cached.isNotEmpty) {
        final decoded = jsonDecode(cached);
        if (decoded is Map) {
          _user = UserModel.fromJson(Map<String, dynamic>.from(decoded));
          _status = AuthStatus.authenticated;
          return;
        }
      }
    } catch (_) {}
    _status = AuthStatus.unauthenticated;
  }

  /// Reloads the profile, e.g. after the email address was verified.
  Future<void> refreshUser() async {
    final res = await ApiClient.get(ApiConstants.me);
    if (res.isSuccess && res.data is Map) {
      _user = UserModel.fromJson(Map<String, dynamic>.from(res.data as Map));
      await TokenStorage.saveCachedUser(jsonEncode(_user!.toJson()));
      notifyListeners();
    }
  }

  /// Confirms the email address with the code from the verification mail.
  /// Returns null when it worked, otherwise the server's message.
  Future<String?> verifyEmail(String code) async {
    final res = await ApiClient.post(ApiConstants.verifyEmail,
        body: {'code': code.trim()});
    if (!res.isSuccess) return res.errorMessage ?? 'That code did not work';
    await refreshUser();
    return null;
  }

  /// Sends a new verification code. Returns null when sent, otherwise the server's message.
  Future<String?> resendVerification() async {
    final res = await ApiClient.post(ApiConstants.resendVerification);
    if (res.isSuccess) return null;
    if (res.code == 'ALREADY_VERIFIED') {
      await refreshUser();
    }
    return res.errorMessage ?? 'Could not send a new code';
  }

  /// Asks for a password reset mail. The server answers the same whether or not the address exists.
  Future<String?> forgotPassword(String email) async {
    final res = await ApiClient.post(ApiConstants.forgotPassword,
        body: {'email': email.trim()}, requiresAuth: false);
    return res.isSuccess ? null : (res.errorMessage ?? 'Request failed');
  }

  /// Changes the password; the server ends other sessions and returns a new token pair.
  Future<String?> changePassword(String currentPassword, String newPassword) async {
    final res = await ApiClient.patch(ApiConstants.changePassword, body: {
      'currentPassword': currentPassword,
      'newPassword': newPassword,
    });
    if (!res.isSuccess) return res.errorMessage ?? 'Could not change the password';
    final data = res.data;
    if (data is Map && data['accessToken'] != null) {
      await TokenStorage.saveTokens(
        accessToken: data['accessToken'].toString(),
        refreshToken: data['refreshToken']?.toString(),
      );
    }
    return null;
  }

  /// Saves the first and last name.
  Future<String?> updateName(String firstName, String lastName) async {
    final res = await ApiClient.patch(ApiConstants.me, body: {
      'first_name': firstName.trim(),
      'last_name': lastName.trim(),
    });
    if (!res.isSuccess) return res.errorMessage ?? 'Could not save your name';
    await refreshUser();
    return null;
  }

  /// Saves the app language; null follows the device.
  Future<String?> updateLocale(String? locale) async {
    final res = await ApiClient.patch(ApiConstants.myPreferences,
        body: {'locale': locale});
    if (!res.isSuccess) return res.errorMessage ?? 'Could not save the language';
    await refreshUser();
    return null;
  }

  /// Signs in with email and password. Returns true when signed in; false with [errorMessage] set,
  /// or false with [mfaPending] true when a code from the authenticator app is needed next.
  Future<bool> login(String email, String password) async {
    _errorMessage = null;
    _mfaToken = null;
    _setBusy(true);

    final res = await ApiClient.post(
      ApiConstants.login,
      body: {'email': email.trim(), 'password': password},
      requiresAuth: false,
    );

    var signedIn = false;
    if (res.isSuccess && res.data is Map<String, dynamic>) {
      final data = res.data as Map<String, dynamic>;
      if (data['mfaRequired'] == true && data['mfaToken'] is String) {
        _mfaToken = data['mfaToken'] as String;
      } else {
        signedIn = await _completeSignIn(data);
      }
    }
    if (!signedIn && !mfaPending) {
      _errorMessage = res.errorMessage ?? 'Invalid email or password';
      _status = AuthStatus.unauthenticated;
    }
    _setBusy(false);
    return signedIn;
  }

  /// Second sign-in step: a 6-digit authenticator code, or one of the recovery codes.
  Future<bool> verifyMfa({String? code, String? recoveryCode}) async {
    final token = _mfaToken;
    if (token == null) return false;
    _errorMessage = null;
    _setBusy(true);

    final res = await ApiClient.post(
      ApiConstants.mfaVerify,
      body: {
        'mfaToken': token,
        if (code != null) 'code': code.replaceAll(RegExp(r'\s+'), ''),
        if (recoveryCode != null) 'recoveryCode': recoveryCode.trim(),
      },
      requiresAuth: false,
    );

    var signedIn = false;
    if (res.isSuccess && res.data is Map<String, dynamic>) {
      signedIn = await _completeSignIn(res.data as Map<String, dynamic>);
    } else {
      if (res.code == 'MFA_CHALLENGE_INVALID') _mfaToken = null;
      _errorMessage = res.errorMessage ?? 'That code did not work';
    }
    _setBusy(false);
    return signedIn;
  }

  /// A random secret that binds a social sign-in to this app: 32 bytes, 43 URL-safe characters.
  /// The web view starts the sign-in with it and only this app can then redeem the code.
  static String newOAuthVerifier() {
    final random = Random.secure();
    final bytes = List<int>.generate(32, (_) => random.nextInt(256));
    return base64Url.encode(bytes).replaceAll('=', '');
  }

  /// Which social sign-ins the server has switched on, e.g. {'microsoft': true, 'apple': false}.
  /// Empty when the server cannot be reached, so no social buttons show.
  Future<Map<String, bool>> loadSocialProviders() async {
    final res = await ApiClient.get(ApiConstants.authProviders, requiresAuth: false);
    final data = res.data;
    if (!res.isSuccess || data is! Map) return const {};
    return {
      for (final entry in data.entries)
        if (entry.key is String) entry.key as String: entry.value == true,
    };
  }

  /// Finishes a social sign-in: redeems the one-time [code] from the web view with the [verifier]
  /// the sign-in started with. Like [login], may leave [mfaPending] true for the code step.
  Future<bool> completeSocialSignIn(String code, String verifier) async {
    _errorMessage = null;
    _mfaToken = null;
    _setBusy(true);

    final res = await ApiClient.post(
      ApiConstants.oauthExchange,
      body: {'code': code, 'verifier': verifier},
      requiresAuth: false,
    );

    var signedIn = false;
    if (res.isSuccess && res.data is Map) {
      final data = Map<String, dynamic>.from(res.data as Map);
      if (data['mfaRequired'] == true && data['mfaToken'] is String) {
        _mfaToken = data['mfaToken'] as String;
      } else {
        signedIn = await _completeSignIn(data);
      }
    }
    if (!signedIn && !mfaPending) {
      _errorMessage = res.errorMessage ?? 'Sign-in did not work. Please try again.';
      _status = AuthStatus.unauthenticated;
    }
    _setBusy(false);
    return signedIn;
  }

  /// Leaves the code step and goes back to email and password.
  void cancelMfa() {
    _mfaToken = null;
    _errorMessage = null;
    notifyListeners();
  }

  /// Stable reason for the last failed sign-up, e.g. TOO_YOUNG (phase 7).
  String? _errorCode;
  String? get errorCode => _errorCode;

  /// True after a sign-up from someone under the consent age: a parent has to agree first.
  bool _needsGuardian = false;
  bool get needsGuardian => _needsGuardian;

  /// Signs this device out without calling the server, e.g. after the account was scheduled
  /// for deletion (the server has already ended every session).
  Future<void> forgetSession() async {
    await TokenStorage.clear();
    _mfaToken = null;
    _user = null;
    _status = AuthStatus.unauthenticated;
    notifyListeners();
  }

  Future<bool> register({
    required String email,
    required String password,
    required String firstName,
    required String lastName,
    required String birthDate,
    required bool acceptTerms,
    bool marketingOptIn = false,
    String role = 'student',
  }) async {
    _errorMessage = null;
    _errorCode = null;
    _needsGuardian = false;
    _setBusy(true);

    final res = await ApiClient.post(
      ApiConstants.register,
      body: {
        'email': email.trim(),
        'password': password,
        'first_name': firstName.trim(),
        'last_name': lastName.trim(),
        'role': role,
        'birth_date': birthDate,
        'accept_terms': acceptTerms,
        'marketing_opt_in': marketingOptIn,
      },
      requiresAuth: false,
    );

    if (res.isSuccess && res.data is Map) {
      final data = Map<String, dynamic>.from(res.data as Map);
      final privacy = data['privacy'];
      _needsGuardian = privacy is Map && privacy['needs_guardian'] == true;
      // The sign-up response already carries the session: no second sign-in.
      final signedIn = await _completeSignIn(data);
      if (!signedIn) {
        _errorMessage = 'Account created. Please sign in.';
        _status = AuthStatus.unauthenticated;
      }
      _setBusy(false);
      return signedIn;
    }

    _errorCode = res.code;
    _errorMessage = res.errorMessage ?? 'Failed to register account';
    _status = AuthStatus.unauthenticated;
    _setBusy(false);
    return false;
  }

  /// Ends this device's session on the server, then forgets the tokens.
  Future<void> logout() async {
    final refreshToken = await TokenStorage.getRefreshToken();
    if (refreshToken != null && refreshToken.isNotEmpty) {
      await ApiClient.post(
        ApiConstants.logout,
        body: {'refreshToken': refreshToken},
        requiresAuth: false,
      );
    }
    await TokenStorage.clear();
    _mfaToken = null;
    _user = null;
    _status = AuthStatus.unauthenticated;
    notifyListeners();
  }
}
