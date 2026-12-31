import 'package:flutter_test/flutter_test.dart';
import 'package:axumia_learning/models/quiz_model.dart';

PastQuizAttemptModel _attempt(String status) => PastQuizAttemptModel.fromJson({
      'id': status,
      'score': 50,
      'passed': false,
      'status': status,
    });

void main() {
  group('quizAttemptsExhausted', () {
    test('0 attempts means unlimited', () {
      expect(quizAttemptsExhausted(0, [_attempt('submitted'), _attempt('submitted')]), isFalse);
    });

    test('is true once every allowed attempt is used', () {
      expect(quizAttemptsExhausted(2, [_attempt('submitted')]), isFalse);
      expect(quizAttemptsExhausted(2, [_attempt('submitted'), _attempt('expired')]), isTrue);
    });

    test('an attempt in progress can still be resumed', () {
      expect(quizAttemptsExhausted(1, [_attempt('in_progress')]), isFalse);
    });
  });

  test('QuizModel.fromJson keeps max_attempts 0 (unlimited)', () {
    final quiz = QuizModel.fromJson({'id': 'q1', 'max_attempts': 0});
    expect(quiz.maxAttempts, 0);
  });

  test('QuizAttemptResultModel.fromJson reads attempts_left', () {
    expect(QuizAttemptResultModel.fromJson({'attempts_left': 0}).attemptsLeft, 0);
    expect(QuizAttemptResultModel.fromJson({'attempts_left': null}).attemptsLeft, isNull);
  });
}
