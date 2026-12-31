import 'package:flutter/material.dart';
import '../core/constants/api_constants.dart';
import '../core/network/api_client.dart';
import '../models/instructor_earnings_model.dart';

class InstructorProvider extends ChangeNotifier {
  InstructorEarningsModel? _earnings;
  bool _isLoading = false;
  bool _isSubmittingPayout = false;
  String? _error;

  InstructorEarningsModel? get earnings => _earnings;
  bool get isLoading => _isLoading;
  bool get isSubmittingPayout => _isSubmittingPayout;
  String? get error => _error;

  Future<void> fetchEarnings() async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final res = await ApiClient.get(ApiConstants.earnings);
      if (res.isSuccess && res.data != null) {
        _earnings = InstructorEarningsModel.fromJson(res.data);
      } else {
        _error = res.errorMessage ?? 'Failed to load earnings';
      }
    } catch (e) {
      _error = 'Error loading financial earnings: $e';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// Asks for a payout. A first payout to a new account answers with the reason code
  /// DESTINATION_CONFIRMATION_REQUIRED: the server mails a 6-digit code, and the same request is
  /// sent again with [confirmationCode]. MFA_REQUIRED means two-step sign-in must be on first.
  Future<({bool success, String? errorMessage, String? code})> requestPayout({
    required double amount,
    required String method,
    required String accountDetails,
    String? confirmationCode,
  }) async {
    _isSubmittingPayout = true;
    notifyListeners();

    try {
      final res = await ApiClient.post(
        ApiConstants.requestPayout,
        body: {
          'amount': amount,
          'method': method,
          'account_details': accountDetails,
          if (confirmationCode != null && confirmationCode.trim().isNotEmpty)
            'confirmation_code': confirmationCode.trim(),
        },
      );

      if (res.isSuccess) {
        await fetchEarnings();
        _isSubmittingPayout = false;
        notifyListeners();
        return (success: true, errorMessage: null, code: null);
      }
      _isSubmittingPayout = false;
      notifyListeners();
      return (success: false, errorMessage: res.errorMessage ?? 'Payout request failed', code: res.code);
    } catch (e) {
      _isSubmittingPayout = false;
      notifyListeners();
      return (success: false, errorMessage: e.toString(), code: null);
    }
  }
}
