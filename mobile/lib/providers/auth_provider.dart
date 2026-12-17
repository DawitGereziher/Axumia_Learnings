import 'dart:convert';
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
      if (res.isSuccess && res.data != null) {
        _user = UserModel.fromJson(res.data);
        _status = AuthStatus.authenticated;
        await TokenStorage.saveCachedUser(jsonEncode(_user!.toJson()));
      } else {
        // The client already tried a refresh; the session is gone.
        if (res.statusCode == 401) await TokenStorage.clear();
        _status = AuthStatus.unauthenticated;
      }
    } catch (_) {
      _status = AuthStatus.unauthenticated;
    }
    notifyListeners();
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

    if (res.isSuccess) {
      final privacy = res.data is Map ? (res.data as Map)['privacy'] : null;
      _needsGuardian = privacy is Map && privacy['needs_guardian'] == true;
      // Auto-login after successful registration
      _busy = false;
      return await login(email, password);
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
