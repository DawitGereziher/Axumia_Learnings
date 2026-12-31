import 'package:flutter_test/flutter_test.dart';
import 'package:axumia_learning/screens/messages/messages_api.dart';

void main() {
  group('MessagesApi.name (part 26)', () {
    test('joins the first and last name', () {
      expect(MessagesApi.name({'first_name': 'Abebe', 'last_name': 'Kebede'}, 'Someone'), 'Abebe Kebede');
    });

    test('falls back when there is no name', () {
      expect(MessagesApi.name({'first_name': null, 'last_name': ' '}, 'Someone'), 'Someone');
      expect(MessagesApi.name(null, 'Someone'), 'Someone');
    });

    test('offers the same report reasons as the server', () {
      expect(reportReasons, ['harassment', 'spam', 'scam', 'inappropriate', 'off_platform_payment', 'other']);
    });
  });
}
