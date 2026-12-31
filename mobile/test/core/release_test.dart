import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:axumia_learning/core/config/app_config.dart';
import 'package:axumia_learning/core/services/crash_reporter.dart';

void main() {
  group('AppConfig.releaseProblems', () {
    test('lets debug and profile builds run with the development defaults', () {
      expect(AppConfig.releaseProblems(release: false), isEmpty);
    });

    test('accepts a production build with real https servers', () {
      expect(
        AppConfig.releaseProblems(
          release: true,
          env: 'production',
          apiBaseUrl: 'https://api.axumia.com',
          webBaseUrl: 'https://learn.axumia.com',
        ),
        isEmpty,
      );
    });

    test('stops a release build without addresses, with http or with sample hosts', () {
      expect(
        AppConfig.releaseProblems(release: true, env: 'dev', apiBaseUrl: '', webBaseUrl: 'http://learn.axumia.com'),
        [
          'APP_ENV is "dev"; a release build must be staging or production.',
          'API_BASE_URL is not set.',
          'WEB_BASE_URL must use https.',
        ],
      );
      expect(
        AppConfig.releaseProblems(
          release: true,
          env: 'staging',
          apiBaseUrl: 'https://api.example.com',
          webBaseUrl: 'https://10.0.2.2',
        ),
        hasLength(2),
      );
    });
  });

  group('CrashReporter', () {
    setUp(CrashReporter.resetForTest);

    test('builds a report the API accepts and sends each error once', () {
      final report = CrashReporter.buildReport(StateError('Lesson list was empty'), StackTrace.fromString('#0 main'), platform: 'android');
      expect(report, isNotNull);
      expect(report!['platform'], 'android');
      expect(report['kind'], 'StateError');
      expect(report['message'], 'Bad state: Lesson list was empty');
      expect(report['stack'], '#0 main');
      expect(report['environment'], 'dev');
      expect(CrashReporter.buildReport(StateError('Lesson list was empty'), null, platform: 'android'), isNull);
    });

    test('stops after the per-session limit', () {
      for (var i = 0; i < CrashReporter.maxPerSession; i++) {
        expect(CrashReporter.buildReport(Exception('e$i'), null, platform: 'ios'), isNotNull);
      }
      expect(CrashReporter.buildReport(Exception('one more'), null, platform: 'ios'), isNull);
    });

    test('turns any Dart type name into one the API takes', () {
      expect(CrashReporter.safeKind('Map<String, int>'), 'Map<String__int>');
      expect(CrashReporter.safeKind(''), 'Error');
    });

    test('posts the report as JSON and never throws when the network fails', () async {
      CrashReporter.reportInDebug = true;
      late http.Request seen;
      CrashReporter.clientFactory = () => MockClient((request) async {
            seen = request;
            return http.Response('', 204);
          });
      await CrashReporter.report(ArgumentError('bad slug'), null);
      expect(seen.url.path, '/api/telemetry/client-errors');
      expect(jsonDecode(seen.body)['kind'], 'ArgumentError');

      CrashReporter.clientFactory = () => MockClient((_) async => throw Exception('offline'));
      await CrashReporter.report(ArgumentError('another'), null);
      CrashReporter.reportInDebug = false;
    });
  });
}
