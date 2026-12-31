import 'package:flutter/foundation.dart';
import '../constants/api_constants.dart';

/// What this build is (platform checklist part 7). Set at build time from one of the files in
/// mobile/config/, e.g. `flutter build appbundle --dart-define-from-file=config/production.json`.
class AppConfig {
  /// dev, staging or production
  static const String environment = String.fromEnvironment('APP_ENV', defaultValue: 'dev');

  /// The version people see in the store, e.g. 1.2.0+15 (CI passes --dart-define=APP_VERSION=…)
  static const String version = String.fromEnvironment('APP_VERSION', defaultValue: '0.0.0-dev');

  static const Set<String> environments = {'dev', 'staging', 'production'};

  /// Why a release build must not run, or an empty list when it may. A store build that still
  /// points at a laptop, plain http or a sample host would sign people into nothing, or send
  /// their password unencrypted, so it stops at a clear screen instead.
  static List<String> releaseProblems({
    bool release = kReleaseMode,
    String? env,
    String? apiBaseUrl,
    String? webBaseUrl,
  }) {
    if (!release) return const [];
    final problems = <String>[];
    final environment = env ?? AppConfig.environment;
    if (environment != 'staging' && environment != 'production') {
      problems.add('APP_ENV is "$environment"; a release build must be staging or production.');
    }
    final urls = {
      'API_BASE_URL': apiBaseUrl ?? ApiConstants.configuredBaseUrl,
      'WEB_BASE_URL': webBaseUrl ?? ApiConstants.configuredWebUrl,
    };
    urls.forEach((name, value) {
      final uri = Uri.tryParse(value);
      if (value.isEmpty || uri == null || !uri.hasAuthority) {
        problems.add('$name is not set.');
      } else if (uri.scheme != 'https') {
        problems.add('$name must use https.');
      } else if (isSampleHost(uri.host)) {
        problems.add('$name points at ${uri.host}, which is not a real server.');
      }
    });
    return problems;
  }

  /// Hosts that only exist on a developer's machine or in examples.
  static bool isSampleHost(String host) {
    final h = host.toLowerCase();
    return h == 'localhost' ||
        h == '10.0.2.2' ||
        h.startsWith('127.') ||
        h.startsWith('192.168.') ||
        h.endsWith('.local') ||
        h == 'example.com' ||
        h.endsWith('.example.com') ||
        h.endsWith('.example');
  }
}
