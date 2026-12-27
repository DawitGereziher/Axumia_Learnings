import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../constants/api_constants.dart';
import '../storage/token_storage.dart';

class ApiResponse {
  final bool isSuccess;
  final int statusCode;
  final dynamic data;
  final String? errorMessage;

  /// Stable reason from the API, e.g. MFA_REQUIRED or EMAIL_NOT_VERIFIED.
  final String? code;

  ApiResponse({
    required this.isSuccess,
    required this.statusCode,
    this.data,
    this.errorMessage,
    this.code,
  });
}

/// HTTP client for the API. The access token is sent as a bearer header; when it has expired the
/// client rotates the refresh token once (shared by concurrent requests) and retries.
class ApiClient {
  static Completer<bool>? _refreshing;

  /// Called when the session cannot be refreshed, so the app can show the sign-in screen.
  static void Function()? onSessionExpired;

  /// Reasons the API refuses an action until the account does something first. The app opens the
  /// matching screen (verify the email address, finish the privacy questions) when one comes back.
  static const Set<String> accountActionCodes = {'EMAIL_NOT_VERIFIED', 'PRIVACY_ONBOARDING_REQUIRED'};

  /// Called with one of [accountActionCodes] when a request is refused for that reason.
  static void Function(String code)? onAccountActionRequired;

  /// Rotates the refresh token. Each refresh token works once; the new pair replaces it.
  static Future<bool> refreshSession() async {
    final inFlight = _refreshing;
    if (inFlight != null) return inFlight.future;
    final completer = Completer<bool>();
    _refreshing = completer;
    try {
      final refreshToken = await TokenStorage.getRefreshToken();
      if (refreshToken == null || refreshToken.isEmpty) {
        completer.complete(false);
        return completer.future;
      }
      final response = await http
          .post(
            _buildUri(ApiConstants.refresh),
            headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
            body: jsonEncode({'refreshToken': refreshToken}),
          )
          .timeout(const Duration(seconds: 15));
      if (response.statusCode == 200) {
        final data = jsonDecode(response.body) as Map<String, dynamic>;
        final access = data['accessToken'] as String?;
        if (access != null) {
          await TokenStorage.saveTokens(
            accessToken: access,
            refreshToken: data['refreshToken'] as String?,
          );
          completer.complete(true);
          return completer.future;
        }
      }
      if (response.statusCode == 401) {
        final code = _codeOf(response.body);
        if (code == 'REFRESH_SUPERSEDED') {
          // Another request already rotated this token; use the pair it stored.
          final current = await TokenStorage.getRefreshToken();
          completer.complete(current != null && current != refreshToken);
          return completer.future;
        }
        await TokenStorage.clear();
        onSessionExpired?.call();
      }
      completer.complete(false);
    } catch (e) {
      debugPrint('ApiClient.refreshSession error: $e');
      if (!completer.isCompleted) completer.complete(false);
    } finally {
      _refreshing = null;
    }
    return completer.future;
  }

  static String? _codeOf(String body) {
    try {
      final decoded = jsonDecode(body);
      return decoded is Map && decoded['code'] is String ? decoded['code'] as String : null;
    } catch (_) {
      return null;
    }
  }

  /// Sends a request; on 401 for an authenticated call, refreshes once and sends it again.
  static Future<ApiResponse> _send(
    String method,
    String path,
    Future<http.Response> Function(Map<String, String> headers) send, {
    required bool requiresAuth,
  }) async {
    try {
      var response = await send(await _headers(requiresAuth: requiresAuth))
          .timeout(const Duration(seconds: 15));
      if (response.statusCode == 401 && requiresAuth && await refreshSession()) {
        response = await send(await _headers(requiresAuth: requiresAuth))
            .timeout(const Duration(seconds: 15));
      }
      final result = handleResponse(response);
      final code = result.code;
      if (result.statusCode == 403 && code != null && accountActionCodes.contains(code)) {
        onAccountActionRequired?.call(code);
      }
      return result;
    } catch (e) {
      debugPrint('ApiClient.$method error on $path: $e');
      return ApiResponse(
        isSuccess: false,
        statusCode: 0,
        errorMessage: 'Network error. Please check your connection.',
      );
    }
  }

  static Future<Map<String, String>> _headers({bool requiresAuth = true}) async {
    final headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };

    if (requiresAuth) {
      final token = await TokenStorage.getAccessToken();
      if (token != null && token.isNotEmpty) {
        headers['Authorization'] = 'Bearer $token';
      }
    }

    return headers;
  }

  static Uri _buildUri(String path, [Map<String, dynamic>? queryParams]) {
    final base = ApiConstants.baseUrl;
    final url = '$base$path';
    if (queryParams != null && queryParams.isNotEmpty) {
      final queryString = queryParams.entries
          .where((e) => e.value != null)
          .map((e) => '${Uri.encodeComponent(e.key)}=${Uri.encodeComponent(e.value.toString())}')
          .join('&');
      return Uri.parse('$url?$queryString');
    }
    return Uri.parse(url);
  }

  static Future<ApiResponse> get(
    String path, {
    Map<String, dynamic>? queryParams,
    bool requiresAuth = true,
  }) {
    final uri = _buildUri(path, queryParams);
    return _send('get', path, (h) => http.get(uri, headers: h), requiresAuth: requiresAuth);
  }

  static Future<ApiResponse> post(
    String path, {
    dynamic body,
    bool requiresAuth = true,
  }) {
    final uri = _buildUri(path);
    final encoded = body != null ? jsonEncode(body) : null;
    return _send('post', path, (h) => http.post(uri, headers: h, body: encoded), requiresAuth: requiresAuth);
  }

  static Future<ApiResponse> patch(
    String path, {
    dynamic body,
    bool requiresAuth = true,
  }) {
    final uri = _buildUri(path);
    final encoded = body != null ? jsonEncode(body) : null;
    return _send('patch', path, (h) => http.patch(uri, headers: h, body: encoded), requiresAuth: requiresAuth);
  }

  static Future<ApiResponse> put(
    String path, {
    dynamic body,
    bool requiresAuth = true,
  }) {
    final uri = _buildUri(path);
    final encoded = body != null ? jsonEncode(body) : null;
    return _send('put', path, (h) => http.put(uri, headers: h, body: encoded), requiresAuth: requiresAuth);
  }

  static Future<ApiResponse> delete(
    String path, {
    bool requiresAuth = true,
  }) {
    final uri = _buildUri(path);
    return _send('delete', path, (h) => http.delete(uri, headers: h), requiresAuth: requiresAuth);
  }

  /// GET that returns the raw response (e.g. a PDF); refreshes the session once on 401.
  /// Returns null when the request could not be sent.
  static Future<http.Response?> getRaw(String path) async {
    final uri = _buildUri(path);
    try {
      var response = await http.get(uri, headers: await _headers()).timeout(const Duration(seconds: 30));
      if (response.statusCode == 401 && await refreshSession()) {
        response = await http.get(uri, headers: await _headers()).timeout(const Duration(seconds: 30));
      }
      return response;
    } catch (e) {
      debugPrint('ApiClient.getRaw error on $path: $e');
      return null;
    }
  }

  /// Turns an HTTP response into an [ApiResponse] with the server's message and reason code.
  static ApiResponse handleResponse(http.Response response) {
    dynamic decodedBody;
    try {
      if (response.body.isNotEmpty) {
        decodedBody = jsonDecode(response.body);
      }
    } catch (_) {
      decodedBody = response.body;
    }

    final isSuccess = response.statusCode >= 200 && response.statusCode < 300;

    String? errorMsg;
    String? code;
    if (!isSuccess) {
      if (decodedBody is Map && decodedBody['code'] is String) {
        code = decodedBody['code'] as String;
      }
      if (decodedBody is Map && decodedBody.containsKey('message')) {
        final m = decodedBody['message'];
        errorMsg = m is List ? m.join(', ') : m.toString();
      } else if (decodedBody is Map && decodedBody['error'] is String && decodedBody['error'] != code) {
        // D-auth puts the readable message in "error".
        errorMsg = decodedBody['error'] as String;
      } else if (response.statusCode == 401) {
        errorMsg = 'Session expired. Please log in again.';
      } else if (response.statusCode == 403) {
        errorMsg = 'You do not have permission to perform this action.';
      } else {
        errorMsg = 'Request failed (${response.statusCode})';
      }
    }

    return ApiResponse(
      isSuccess: isSuccess,
      statusCode: response.statusCode,
      data: decodedBody,
      errorMessage: errorMsg,
      code: code,
    );
  }
}
