import 'dart:async';
import 'package:flutter/material.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';
import '../../models/quiz_model.dart';

class QuizSheet extends StatefulWidget {
  final String lessonId;
  final VoidCallback? onQuizPassed;

  const QuizSheet({super.key, required this.lessonId, this.onQuizPassed});

  @override
  State<QuizSheet> createState() => _QuizSheetState();
}

class _QuizSheetState extends State<QuizSheet> {
  QuizModel? _quiz;
  List<PastQuizAttemptModel> _pastAttempts = [];
  bool _isLoading = true;
  String? _error;

  // Active taking state
  bool _hasStarted = false;
  final Map<String, String> _selectedAnswers = {};
  int _currentQuestionIndex = 0;
  bool _isSubmitting = false;

  // Answers are saved on the server a moment after each change (part 19)
  Timer? _saveTimer;

  // Timer
  Timer? _countdownTimer;
  int _secondsRemaining = 0;

  // Result state
  QuizAttemptResultModel? _result;

  // The attempt the server started; its questions and deadline are the server's
  StartedQuizAttemptModel? _attempt;
  Duration _clockSkew = Duration.zero;
  bool _isStarting = false;

  /// The server's QUIZ_ATTEMPTS_EXHAUSTED message, shown under the start button.
  String? _attemptsError;

  bool get _attemptsUsedUp =>
      _attemptsError != null ||
      (_quiz != null && quizAttemptsExhausted(_quiz!.maxAttempts, _pastAttempts)) ||
      _result?.attemptsLeft == 0;

  @override
  void initState() {
    super.initState();
    _fetchQuizData();
  }

  @override
  void dispose() {
    _countdownTimer?.cancel();
    _saveTimer?.cancel();
    super.dispose();
  }

  Future<void> _fetchQuizData() async {
    setState(() {
      _isLoading = true;
      _error = null;
      _attemptsError = null;
    });

    try {
      final res = await ApiClient.get(ApiConstants.lessonQuiz(widget.lessonId));
      if (res.isSuccess && res.data != null) {
        final q = QuizModel.fromJson(res.data);
        _quiz = q;

        // Fetch past attempts
        final attRes = await ApiClient.get(ApiConstants.myQuizAttempts(q.id));
        if (attRes.isSuccess && attRes.data is List) {
          _pastAttempts = (attRes.data as List)
              .map((a) => PastQuizAttemptModel.fromJson(a))
              .toList();
        }
      } else {
        _error = res.errorMessage ?? 'No quiz available for this lesson';
      }
    } catch (e) {
      _error = 'Error loading quiz: $e';
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  int _secondsLeft(DateTime deadline) {
    final now = DateTime.now().add(_clockSkew);
    final left = deadline.difference(now).inSeconds;
    return left < 0 ? 0 : left;
  }

  /// Starts an attempt on the server, or resumes the open one.
  Future<void> _startQuiz() async {
    if (_quiz == null || _isStarting) return;
    setState(() => _isStarting = true);
    try {
      final res = await ApiClient.post(ApiConstants.startQuizAttempt(_quiz!.id));
      if (!mounted) return;
      if (res.code == 'QUIZ_ATTEMPTS_EXHAUSTED') {
        setState(() => _attemptsError =
            res.errorMessage ?? AppLocalizations.of(context).quizAttemptsExhausted);
        return;
      }
      if (!res.isSuccess || res.data == null) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(res.errorMessage ?? 'Could not start the quiz'), backgroundColor: AppColors.error),
          );
        }
        return;
      }
      final attempt = StartedQuizAttemptModel.fromJson(res.data);
      if (attempt.questions.isEmpty) return;
      _clockSkew = attempt.serverTime.difference(DateTime.now());
      _countdownTimer?.cancel();
      _countdownTimer = null;
      setState(() {
        _attempt = attempt;
        _hasStarted = true;
        _selectedAnswers
          ..clear()
          ..addAll(attempt.savedAnswers);
        _currentQuestionIndex = 0;
        _result = null;
        final deadline = attempt.deadlineAt;
        if (deadline != null) {
          _secondsRemaining = _secondsLeft(deadline);
          _countdownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
            final left = _secondsLeft(deadline);
            if (left > 0) {
              if (mounted) setState(() => _secondsRemaining = left);
            } else {
              timer.cancel();
              _handleSubmitAttempt();
            }
          });
        }
      });
    } finally {
      if (mounted) setState(() => _isStarting = false);
    }
  }

  void _setAnswer(String questionId, String value) {
    _selectedAnswers[questionId] = value;
    _saveTimer?.cancel();
    _saveTimer = Timer(const Duration(milliseconds: 1200), _saveAnswers);
  }

  /// Ticks an option on or off in a "choose all that apply" answer ("0,2").
  void _toggleOption(String questionId, int index) {
    final current = (_selectedAnswers[questionId] ?? '')
        .split(',')
        .map((s) => int.tryParse(s.trim()))
        .whereType<int>()
        .toSet();
    if (!current.remove(index)) current.add(index);
    final sorted = current.toList()..sort();
    setState(() => _setAnswer(questionId, sorted.join(',')));
  }

  Future<void> _saveAnswers() async {
    final quiz = _quiz;
    final attempt = _attempt;
    if (quiz == null || attempt == null || !_hasStarted) return;
    await ApiClient.put(
      ApiConstants.saveQuizAnswers(quiz.id, attempt.attemptId),
      body: {
        'answers': [
          for (final e in _selectedAnswers.entries) {'question_id': e.key, 'answer': e.value},
        ],
      },
    );
  }

  Future<void> _handleSubmitAttempt() async {
    if (_quiz == null || _attempt == null || _isSubmitting) return;

    _saveTimer?.cancel();
    _countdownTimer?.cancel();
    setState(() => _isSubmitting = true);

    try {
      // Choice answers are the index of the option as shown in this attempt
      final answersPayload = _attempt!.questions.map((q) {
        return {'question_id': q.id, 'answer': _selectedAnswers[q.id] ?? ''};
      }).toList();

      final res = await ApiClient.post(
        ApiConstants.submitQuizAttempt(_quiz!.id),
        body: {
          'attempt_id': _attempt!.attemptId,
          'answers': answersPayload,
        },
      );

      if (!mounted) return;
      if (res.isSuccess && res.data != null) {
        final attemptResult = QuizAttemptResultModel.fromJson(res.data);
        setState(() {
          _result = attemptResult;
          _hasStarted = false;
        });
        _refreshAttempts();

        // The server awards the quiz XP itself when it grades a pass.
        if (attemptResult.passed) widget.onQuizPassed?.call();
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(res.errorMessage ?? 'Submission failed'), backgroundColor: AppColors.error),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error submitting quiz: $e'), backgroundColor: AppColors.error),
        );
      }
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  Future<void> _refreshAttempts() async {
    if (_quiz == null) return;
    final attRes = await ApiClient.get(ApiConstants.myQuizAttempts(_quiz!.id));
    if (attRes.isSuccess && attRes.data is List && mounted) {
      setState(() {
        _pastAttempts = (attRes.data as List).map((a) => PastQuizAttemptModel.fromJson(a)).toList();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_isLoading) {
      return const Center(child: CircularProgressIndicator(color: AppColors.primary));
    }

    if (_error != null || _quiz == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(Icons.quiz_outlined, size: 48, color: AppColors.textMuted),
              const SizedBox(height: 12),
              Text(_error ?? 'No quiz found', textAlign: TextAlign.center, style: const TextStyle(color: AppColors.textMuted, fontSize: 13)),
              const SizedBox(height: 12),
              OutlinedButton(onPressed: _fetchQuizData, child: const Text('Refresh')),
            ],
          ),
        ),
      );
    }

    if (_result != null) {
      return _buildResultView(_result!);
    }

    if (_hasStarted) {
      return _buildTakingView(_quiz!);
    }

    return _buildOverviewView(_quiz!);
  }

  Widget _buildOverviewView(QuizModel quiz) {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  quiz.title,
                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18, color: AppColors.textPrimary),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: AppColors.primary.withOpacity(0.12),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  '${quiz.questionCount} Questions',
                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.primaryLight),
                ),
              ),
            ],
          ),
          if (quiz.description != null && quiz.description!.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(quiz.description!, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, height: 1.4)),
          ],
          const SizedBox(height: 18),

          // Criteria chips
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppColors.surfaceElevated,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: AppColors.cardBorder),
            ),
            child: Column(
              children: [
                _buildCriteriaRow(Icons.check_circle_outline_rounded, 'Passing Score', '${quiz.passScore}% minimum'),
                const Divider(height: 16),
                _buildCriteriaRow(Icons.timer_outlined, 'Time Limit', quiz.timeLimit != null ? '${quiz.timeLimit} minutes' : 'Unlimited'),
                const Divider(height: 16),
                _buildCriteriaRow(
                  Icons.replay_rounded,
                  'Max Attempts',
                  quiz.maxAttempts <= 0
                      ? AppLocalizations.of(context).unlimitedAttempts
                      : AppLocalizations.of(context)
                          .attemptsAllowed
                          .replaceAll('{max}', '${quiz.maxAttempts}')
                          .replaceAll('{used}', '${_pastAttempts.length}'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),

          // Start Button
          SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              onPressed: quiz.questionCount > 0 && !_isStarting && !_attemptsUsedUp ? _startQuiz : null,
              icon: const Icon(Icons.play_arrow_rounded),
              label: Text(_isStarting
                  ? 'Starting…'
                  : _pastAttempts.any((a) => a.status == 'in_progress')
                      ? 'Resume Quiz'
                      : _pastAttempts.isEmpty
                          ? 'Start Quiz'
                          : 'Retake Quiz'),
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.accentGreen,
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
            ),
          ),
          if (_attemptsUsedUp) _buildAttemptsMessage(),

          // Past attempts
          if (_pastAttempts.isNotEmpty) ...[
            const SizedBox(height: 24),
            const Text('Past Attempts', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: AppColors.textPrimary)),
            const SizedBox(height: 10),
            ..._pastAttempts.where((a) => a.status != 'in_progress').map((att) {
              return Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                decoration: BoxDecoration(
                  color: AppColors.surfaceElevated,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.cardBorder),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      att.status == 'expired' ? 'Time ran out' : 'Score: ${att.score.toStringAsFixed(0)}%',
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        color: att.passed ? AppColors.accentGreen : AppColors.error,
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(
                        color: (att.passed ? AppColors.accentGreen : AppColors.error).withOpacity(0.12),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        att.passed ? 'PASSED' : 'FAILED',
                        style: TextStyle(fontSize: 10, fontWeight: FontWeight.bold, color: att.passed ? AppColors.accentGreen : AppColors.error),
                      ),
                    ),
                  ],
                ),
              );
            }),
          ],
        ],
      ),
    );
  }

  /// Why the quiz cannot be started again: the server's message, or ours until it sends one.
  Widget _buildAttemptsMessage() {
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.info_outline_rounded, size: 16, color: AppColors.error),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              _attemptsError ?? AppLocalizations.of(context).quizAttemptsExhausted,
              style: const TextStyle(fontSize: 12, color: AppColors.error),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildCriteriaRow(IconData icon, String label, String value) {
    return Row(
      children: [
        Icon(icon, size: 18, color: AppColors.primaryLight),
        const SizedBox(width: 10),
        Text(label, style: const TextStyle(fontSize: 12, color: AppColors.textMuted)),
        const Spacer(),
        Text(value, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.textPrimary)),
      ],
    );
  }

  Widget _buildTakingView(QuizModel quiz) {
    final questions = _attempt?.questions ?? const <QuizQuestionModel>[];
    final currentQ = questions[_currentQuestionIndex];
    final selectedAnswer = _selectedAnswers[currentQ.id];

    return Column(
      children: [
        // Top Taking Header
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
          decoration: const BoxDecoration(
            color: AppColors.surfaceElevated,
            border: Border(bottom: BorderSide(color: AppColors.cardBorder)),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Question ${_currentQuestionIndex + 1} of ${questions.length}',
                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: AppColors.textSecondary),
              ),
              if (_countdownTimer != null) ...[
                Row(
                  children: [
                    const Icon(Icons.timer_outlined, size: 16, color: AppColors.accentAmber),
                    const SizedBox(width: 4),
                    Text(
                      '${(_secondsRemaining ~/ 60).toString().padLeft(2, '0')}:${(_secondsRemaining % 60).toString().padLeft(2, '0')}',
                      style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.accentAmber, fontSize: 13),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),

        // Question & Options
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  currentQ.question,
                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16, color: AppColors.textPrimary, height: 1.4),
                ),
                const SizedBox(height: 20),

                // Options list
                if (currentQ.type == 'multiple_select')
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Text(
                      AppLocalizations.of(context).chooseAllThatApply,
                      style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
                    ),
                  ),
                if (currentQ.type == 'multiple_choice' ||
                    currentQ.type == 'true_false' ||
                    currentQ.type == 'multiple_select') ...[
                  ...currentQ.options.asMap().entries.map((entry) {
                    final opt = entry.value;
                    final index = entry.key.toString();
                    final many = currentQ.type == 'multiple_select';
                    final isSelected = many
                        ? (selectedAnswer ?? '').split(',').contains(index)
                        : selectedAnswer == index;
                    return Semantics(
                      checked: isSelected,
                      inMutuallyExclusiveGroup: !many,
                      child: InkWell(
                      onTap: () {
                        if (many) {
                          _toggleOption(currentQ.id, entry.key);
                        } else {
                          setState(() => _setAnswer(currentQ.id, index));
                        }
                      },
                      borderRadius: BorderRadius.circular(12),
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                        decoration: BoxDecoration(
                          color: isSelected ? AppColors.primary.withOpacity(0.18) : AppColors.surfaceElevated,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: isSelected ? AppColors.primary : AppColors.cardBorder,
                            width: isSelected ? 1.5 : 1,
                          ),
                        ),
                        child: Row(
                          children: [
                            Container(
                              width: 20,
                              height: 20,
                              decoration: BoxDecoration(
                                shape: many ? BoxShape.rectangle : BoxShape.circle,
                                borderRadius: many ? BorderRadius.circular(4) : null,
                                border: Border.all(
                                  color: isSelected ? AppColors.primaryLight : AppColors.textMuted,
                                  width: 2,
                                ),
                                color: isSelected ? AppColors.primaryLight : Colors.transparent,
                              ),
                              child: isSelected ? const Icon(Icons.check, size: 12, color: Colors.white) : null,
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Text(
                                opt,
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
                                  color: isSelected ? AppColors.textPrimary : AppColors.textSecondary,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    );
                  }),
                ] else ...[
                  TextFormField(
                    // Keyed by question so moving back shows what was typed
                    key: ValueKey('answer-${currentQ.id}'),
                    initialValue: _selectedAnswers[currentQ.id] ?? '',
                    onChanged: (val) => _setAnswer(currentQ.id, val),
                    decoration: InputDecoration(
                      hintText: AppLocalizations.of(context).typeYourAnswer,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),

        // Navigation Footer
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
          decoration: const BoxDecoration(
            color: AppColors.surface,
            border: Border(top: BorderSide(color: AppColors.cardBorder)),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              if (_currentQuestionIndex > 0)
                OutlinedButton(
                  onPressed: () => setState(() => _currentQuestionIndex--),
                  child: const Text('Previous'),
                )
              else
                const SizedBox.shrink(),
              if (_currentQuestionIndex < questions.length - 1)
                ElevatedButton(
                  onPressed: () => setState(() => _currentQuestionIndex++),
                  child: const Text('Next Question'),
                )
              else
                ElevatedButton(
                  onPressed: _isSubmitting ? null : _handleSubmitAttempt,
                  style: ElevatedButton.styleFrom(backgroundColor: AppColors.accentGreen),
                  child: _isSubmitting
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                      : const Text('Submit Quiz'),
                ),
            ],
          ),
        ),
      ],
    );
  }

  /// Turns a choice index (as shown in this attempt) back into the option text.
  String _answerLabel(String questionId, String answer) {
    final questions = _attempt?.questions ?? const <QuizQuestionModel>[];
    QuizQuestionModel? q;
    for (final item in questions) {
      if (item.id == questionId) q = item;
    }
    if (q == null || q.type == 'text') return answer.isEmpty ? '(empty)' : answer;
    if (q.type == 'multiple_select') {
      final labels = answer
          .split(',')
          .map((s) => int.tryParse(s.trim()))
          .whereType<int>()
          .where((i) => i >= 0 && i < q!.options.length)
          .map((i) => q!.options[i])
          .toList();
      return labels.isEmpty ? '(none)' : labels.join(', ');
    }
    final index = int.tryParse(answer);
    if (index == null || index < 0 || index >= q.options.length) return '(none)';
    return q.options[index];
  }

  Widget _buildResultView(QuizAttemptResultModel result) {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(
        children: [
          // Score summary ring
          Container(
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(
              color: AppColors.surfaceElevated,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: result.passed ? AppColors.accentGreen.withOpacity(0.4) : AppColors.error.withOpacity(0.4)),
            ),
            child: Column(
              children: [
                Text(
                  '${result.score.toStringAsFixed(0)}%',
                  style: TextStyle(
                    fontSize: 48,
                    fontWeight: FontWeight.w900,
                    color: result.passed ? AppColors.accentGreen : AppColors.error,
                  ),
                ),
                Text(
                  result.expired
                      ? 'Time ran out'
                      : result.passed
                          ? '🎉 Congratulations, You Passed!'
                          : 'Needs Improvement',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: result.passed ? AppColors.accentGreen : AppColors.error,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Passing score: ${result.passScore}% · Earned ${result.earned} of ${result.total} pts',
                  style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),

          if (result.expired)
            Padding(
              padding: const EdgeInsets.only(bottom: 16),
              child: Text(
                result.message ?? 'Time ran out before this attempt was submitted, so it was not graded.',
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13, color: AppColors.textMuted),
              ),
            ),
          if (result.gradedSavedAnswers)
            Padding(
              padding: const EdgeInsets.only(bottom: 16),
              child: Text(
                AppLocalizations.of(context).quizGradedSaved,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13, color: AppColors.warning),
              ),
            ),
          if (!result.expired && !result.reviewAvailable)
            Padding(
              padding: const EdgeInsets.only(bottom: 16),
              child: Text(
                _quiz?.reviewMode == 'never'
                    ? 'The instructor does not show the answers for this quiz.'
                    : 'The answers are shown once you pass this quiz or use your last attempt.',
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13, color: AppColors.textMuted),
              ),
            ),

          // Answer Explanations
          if (result.reviewAvailable && result.answers.isNotEmpty) ...[
          const Align(
            alignment: Alignment.centerLeft,
            child: Text('Review Answers', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
          ),
          const SizedBox(height: 10),
          ],

          if (result.reviewAvailable)
          ...result.answers.map((ans) {
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: AppColors.surfaceElevated,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: ans.isCorrect ? AppColors.accentGreen.withOpacity(0.3) : AppColors.error.withOpacity(0.3),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        ans.isCorrect ? Icons.check_circle_rounded : Icons.cancel_rounded,
                        color: ans.isCorrect ? AppColors.accentGreen : AppColors.error,
                        size: 18,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Your answer: ${_answerLabel(ans.questionId, ans.answer)}',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 13,
                            color: ans.isCorrect ? AppColors.textPrimary : AppColors.error,
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (!ans.isCorrect && ans.correctAnswer != null) ...[
                    const SizedBox(height: 4),
                    Text(
                      'Correct answer: ${_answerLabel(ans.questionId, ans.correctAnswer!)}',
                      style: const TextStyle(fontSize: 12, color: AppColors.accentGreen),
                    ),
                  ],
                  if (ans.explanation != null && ans.explanation!.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(ans.explanation!, style: const TextStyle(fontSize: 12, color: AppColors.textMuted)),
                  ],
                ],
              ),
            );
          }),
          const SizedBox(height: 20),

          // Actions
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: _attemptsUsedUp || _isStarting ? null : _startQuiz,
                  child: const Text('Try Again'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: ElevatedButton(
                  onPressed: () {
                    setState(() => _result = null);
                    _fetchQuizData();
                  },
                  child: const Text('Done'),
                ),
              ),
            ],
          ),
          if (_attemptsUsedUp) _buildAttemptsMessage(),
        ],
      ),
    );
  }
}
