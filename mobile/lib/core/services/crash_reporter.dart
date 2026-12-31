import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;
import 'dart:ui' show PlatformDispatcher;
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';
import '../constants/api_constants.dart';

/// Sends errors the app could not recover from to the API (POST /api/telemetry/client-errors),
/// which logs them and passes them to the same error tracking as the server's own errors
/// (platform checklist part 7). Nothing that identifies the person is sent: no account, no
/// token, no address; the API also strips emails and tokens from the message and stack.
class CrashReporter {
  CrashReporter._();

  /// A screen that keeps failing sends a handful of reports, not hundreds.
  static const int maxPerSession = 10;
  static final Set<String> _sent = <String>{};

  /// Replaced in tests.
  @visibleForTesting
  static http.Client Function() clientFactory = http.Client.new;

  /// Debug builds print errors to the console instead, unless this is switched on.
  static bool reportInDebug = false;

  /// Catches errors from Flutter's framework and from code outside it.
  static void install() {
    final previous = FlutterError.onError;
    FlutterError.onError = (FlutterErrorDetails details) {
      previous?.call(details);
      unawaited(report(details.exception, details.stack));
    };
    PlatformDispatcher.instance.onError = (Object error, StackTrace stack) {
      unawaited(report(error, stack));
      return true;
    };
  }

  /// The report for [error], or null when it was already sent or the session sent enough.
  @visibleForTesting
  static Map<String, dynamic>? buildReport(Object error, StackTrace? stack, {required String platform}) {
    final kind = safeKind(error.runtimeType.toString());
    var message = error.toString();
    if (message.length > 1000) message = message.substring(0, 1000);
    if (message.isEmpty) message = kind;
    final key = '$kind:$message';
    if (_sent.contains(key) || _sent.length >= maxPerSession) return null;
    _sent.add(key);
    final trace = stack?.toString();
    return {
      'platform': platform,
      'kind': kind,
      'message': message,
      if (trace != null && trace.isNotEmpty) 'stack': trace.length > 8000 ? trace.substring(0, 8000) : trace,
      if (RegExp(r'^[A-Za-z0-9_.+-]{1,40}$').hasMatch(AppConfig.version)) 'release': AppConfig.version,
      if (AppConfig.environments.contains(AppConfig.environment)) 'environment': AppConfig.environment,
    };
  }

  /// Dart type names can hold spaces and commas (Map<String, int>); the API takes a plain name.
  @visibleForTesting
  static String safeKind(String name) {
    final cleaned = name.replaceAll(RegExp(r'[^A-Za-z0-9_.$<>-]'), '_');
    if (cleaned.isEmpty) return 'Error';
    return cleaned.length > 80 ? cleaned.substring(0, 80) : cleaned;
  }

  @visibleForTesting
  static void resetForTest() => _sent.clear();

  static Future<void> report(Object error, StackTrace? stack) async {
    if (kIsWeb || (kDebugMode && !reportInDebug)) return;
    final body = buildReport(error, stack, platform: Platform.isIOS ? 'ios' : 'android');
    if (body == null) return;
    final client = clientFactory();
    try {
      await client
          .post(
            Uri.parse('${ApiConstants.baseUrl}/api/telemetry/client-errors'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 10));
    } catch (_) {
      // A report that can't be sent is dropped; it must never cause another error.
    } finally {
      client.close();
    }
  }
}
