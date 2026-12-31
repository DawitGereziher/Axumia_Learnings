class QuizQuestionModel {
  final String id;
  final String question;
  final String type; // 'multiple_choice', 'true_false', 'text'
  final List<String> options;
  final int points;
  final int position;

  QuizQuestionModel({
    required this.id,
    required this.question,
    required this.type,
    required this.options,
    required this.points,
    required this.position,
  });

  factory QuizQuestionModel.fromJson(Map<String, dynamic> json) {
    final rawOptions = json['options'];
    final parsedOptions = rawOptions is List
        ? rawOptions.map((e) => e.toString()).toList()
        : <String>[];

    return QuizQuestionModel(
      id: json['id']?.toString() ?? '',
      question: json['question']?.toString() ?? '',
      type: json['type']?.toString() ?? 'multiple_choice',
      options: parsedOptions,
      points: int.tryParse(json['points']?.toString() ?? '1') ?? 1,
      position: int.tryParse(json['position']?.toString() ?? '0') ?? 0,
    );
  }
}

class QuizModel {
  final String id;
  final String title;
  final String? description;
  final int passScore;
  final int? timeLimit; // minutes

  /// 0 means unlimited attempts.
  final int maxAttempts;
  final bool isGating;
  final List<QuizQuestionModel> questions;

  /// Phase 4: questions come from POST /attempts, not with the quiz.
  final bool requiresStart;
  final int questionCount;

  /// after_each_attempt | after_passing | after_last_attempt | never
  final String reviewMode;

  QuizModel({
    required this.id,
    required this.title,
    this.description,
    required this.passScore,
    this.timeLimit,
    required this.maxAttempts,
    required this.isGating,
    required this.questions,
    this.requiresStart = false,
    this.questionCount = 0,
    this.reviewMode = 'after_each_attempt',
  });

  factory QuizModel.fromJson(Map<String, dynamic> json) {
    final rawQuestions = json['questions'];
    final parsedQuestions = rawQuestions is List
        ? rawQuestions.map((q) => QuizQuestionModel.fromJson(q)).toList()
        : <QuizQuestionModel>[];

    return QuizModel(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? 'Lesson Quiz',
      description: json['description']?.toString(),
      passScore: int.tryParse(json['pass_score']?.toString() ?? '70') ?? 70,
      timeLimit: json['time_limit'] != null ? int.tryParse(json['time_limit'].toString()) : null,
      maxAttempts: int.tryParse(json['max_attempts']?.toString() ?? '3') ?? 3,
      isGating: json['is_gating'] == true,
      questions: parsedQuestions,
      requiresStart: json['requires_start'] == true,
      questionCount: int.tryParse(json['question_count']?.toString() ?? '') ?? parsedQuestions.length,
      reviewMode: json['review_mode']?.toString() ?? 'after_each_attempt',
    );
  }
}

/// An attempt started on the server. The deadline is the server's; the app only shows it.
class StartedQuizAttemptModel {
  final String attemptId;
  final DateTime? deadlineAt;
  final DateTime serverTime;
  final List<QuizQuestionModel> questions;

  /// Answers saved earlier on this attempt, put back when it resumes (part 19).
  final Map<String, String> savedAnswers;

  StartedQuizAttemptModel({
    required this.attemptId,
    required this.deadlineAt,
    required this.serverTime,
    required this.questions,
    this.savedAnswers = const {},
  });

  factory StartedQuizAttemptModel.fromJson(Map<String, dynamic> json) {
    final rawQuestions = json['questions'];
    final rawSaved = json['saved_answers'];
    final saved = <String, String>{};
    if (rawSaved is List) {
      for (final a in rawSaved) {
        if (a is Map && a['question_id'] != null && a['answer'] != null) {
          saved[a['question_id'].toString()] = a['answer'].toString();
        }
      }
    }
    return StartedQuizAttemptModel(
      savedAnswers: saved,
      attemptId: json['attempt_id']?.toString() ?? '',
      deadlineAt: DateTime.tryParse(json['deadline_at']?.toString() ?? ''),
      serverTime: DateTime.tryParse(json['server_time']?.toString() ?? '') ?? DateTime.now(),
      questions: rawQuestions is List
          ? rawQuestions.map((q) => QuizQuestionModel.fromJson(q)).toList()
          : <QuizQuestionModel>[],
    );
  }
}

class QuizGradedAnswerModel {
  final String questionId;
  final String answer;
  final bool isCorrect;
  final String? explanation;

  /// Option index as shown in this attempt, or the expected text; only when review is allowed.
  final String? correctAnswer;

  QuizGradedAnswerModel({
    required this.questionId,
    required this.answer,
    required this.isCorrect,
    this.explanation,
    this.correctAnswer,
  });

  factory QuizGradedAnswerModel.fromJson(Map<String, dynamic> json) {
    return QuizGradedAnswerModel(
      questionId: json['question_id']?.toString() ?? '',
      answer: json['answer']?.toString() ?? '',
      isCorrect: json['is_correct'] == true,
      explanation: json['explanation']?.toString(),
      correctAnswer: json['correct_answer']?.toString(),
    );
  }
}

class QuizAttemptResultModel {
  final String attemptId;
  final double score;
  final bool passed;
  final int passScore;
  final int earned;
  final int total;
  final int? timeTaken;
  final List<QuizGradedAnswerModel> answers;
  final bool expired;
  final bool reviewAvailable;
  final String? message;

  /// Time ran out before the learner submitted, so the answers saved before then were graded.
  final bool gradedSavedAnswers;

  /// Attempts still allowed after this one; null when the quiz allows unlimited attempts.
  final int? attemptsLeft;

  QuizAttemptResultModel({
    required this.attemptId,
    required this.score,
    required this.passed,
    required this.passScore,
    required this.earned,
    required this.total,
    this.timeTaken,
    required this.answers,
    this.expired = false,
    this.reviewAvailable = true,
    this.message,
    this.gradedSavedAnswers = false,
    this.attemptsLeft,
  });

  factory QuizAttemptResultModel.fromJson(Map<String, dynamic> json) {
    final rawAnswers = json['answers'];
    final parsedAnswers = rawAnswers is List
        ? rawAnswers.map((a) => QuizGradedAnswerModel.fromJson(a)).toList()
        : <QuizGradedAnswerModel>[];

    return QuizAttemptResultModel(
      attemptId: json['attempt_id']?.toString() ?? '',
      score: double.tryParse(json['score']?.toString() ?? '0') ?? 0.0,
      passed: json['passed'] == true,
      gradedSavedAnswers: json['graded_saved_answers'] == true,
      passScore: int.tryParse(json['pass_score']?.toString() ?? '70') ?? 70,
      earned: int.tryParse(json['earned']?.toString() ?? '0') ?? 0,
      total: int.tryParse(json['total']?.toString() ?? '0') ?? 0,
      timeTaken: json['time_taken'] != null ? int.tryParse(json['time_taken'].toString()) : null,
      answers: parsedAnswers,
      expired: json['expired'] == true || json['status'] == 'expired',
      reviewAvailable: json['review_available'] != false,
      message: json['message']?.toString(),
      attemptsLeft: json['attempts_left'] != null ? int.tryParse(json['attempts_left'].toString()) : null,
    );
  }
}

class PastQuizAttemptModel {
  final String id;
  final double score;
  final bool passed;
  final DateTime completedAt;

  /// in_progress | submitted | expired
  final String status;

  PastQuizAttemptModel({
    required this.id,
    required this.score,
    required this.passed,
    required this.completedAt,
    this.status = 'submitted',
  });

  factory PastQuizAttemptModel.fromJson(Map<String, dynamic> json) {
    return PastQuizAttemptModel(
      id: json['id']?.toString() ?? '',
      score: double.tryParse(json['score']?.toString() ?? '0') ?? 0.0,
      passed: json['passed'] == true,
      completedAt: DateTime.tryParse(json['completed_at']?.toString() ?? '') ?? DateTime.now(),
      status: json['status']?.toString() ?? 'submitted',
    );
  }
}

/// Whether a learner has used every attempt a quiz allows. 0 attempts means unlimited, and an
/// attempt still in progress can always be resumed.
bool quizAttemptsExhausted(int maxAttempts, List<PastQuizAttemptModel> attempts) {
  if (maxAttempts <= 0) return false;
  if (attempts.any((a) => a.status == 'in_progress')) return false;
  return attempts.length >= maxAttempts;
}
