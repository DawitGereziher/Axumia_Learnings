import 'package:flutter_test/flutter_test.dart';
import 'package:axumia_learning/models/quiz_model.dart';

void main() {
  test('a resumed attempt brings back its saved answers', () {
    final attempt = StartedQuizAttemptModel.fromJson({
      'attempt_id': 'a1',
      'deadline_at': null,
      'server_time': '2026-12-27T10:00:00Z',
      'questions': [
        {'id': 'q1', 'question': 'Which are planets?', 'type': 'multiple_select', 'options': ['Pluto', 'Mars', 'Venus']},
      ],
      'saved_answers': [
        {'question_id': 'q1', 'answer': '1,2'},
        {'question_id': null, 'answer': 'x'},
      ],
    });
    expect(attempt.savedAnswers, {'q1': '1,2'});
    expect(attempt.questions.single.type, 'multiple_select');
  });

  test('a result says when saved answers were graded after time ran out', () {
    final result = QuizAttemptResultModel.fromJson({
      'attempt_id': 'a1',
      'score': 50,
      'passed': false,
      'graded_saved_answers': true,
      'answers': [],
    });
    expect(result.gradedSavedAnswers, isTrue);
    expect(QuizAttemptResultModel.fromJson({'attempt_id': 'a2', 'answers': []}).gradedSavedAnswers, isFalse);
  });
}
