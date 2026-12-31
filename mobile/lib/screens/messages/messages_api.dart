import '../../core/constants/api_constants.dart';
import '../../core/network/api_client.dart';

/// Private messages with the same rules as the website (platform checklist part 26).
class MessagesApi {
  static String name(dynamic person, String fallback) {
    if (person is! Map) return fallback;
    final n = [person['first_name'], person['last_name']]
        .where((p) => p != null && '$p'.trim().isNotEmpty)
        .join(' ')
        .trim();
    return n.isEmpty ? fallback : n;
  }

  /// Opens the conversation about a course, booking or help request and returns its id,
  /// or throws the server's message.
  static Future<String> start(String contextType, String contextId, {String? recipientId}) async {
    final res = await ApiClient.post(ApiConstants.conversations, body: {
      'context_type': contextType,
      'context_id': contextId,
      if (recipientId != null) 'recipient_id': recipientId,
    });
    if (!res.isSuccess || res.data is! Map) {
      throw Exception(res.errorMessage ?? 'The conversation could not be opened');
    }
    return '${(res.data as Map)['id']}';
  }
}

const reportReasons = ['harassment', 'spam', 'scam', 'inappropriate', 'off_platform_payment', 'other'];
