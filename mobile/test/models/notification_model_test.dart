import 'package:flutter_test/flutter_test.dart';
import 'package:axumia_learning/models/notification_model.dart';

void main() {
  group('NotificationModel.fromJson', () {
    test('reads the API fields', () {
      final n = NotificationModel.fromJson({
        'id': 'n1',
        'type': 'booking_confirmed',
        'title': 'Your session is confirmed',
        'body': 'See you there.',
        'link': '/my-courses',
        'read_at': null,
        'created_at': '2026-12-16T08:00:00.000Z',
      });
      expect(n.id, 'n1');
      expect(n.type, 'booking_confirmed');
      expect(n.link, '/my-courses');
      expect(n.isUnread, isTrue);
      expect(n.createdAt, DateTime.utc(2026, 12, 16, 8));
    });

    test('drops links that leave the app', () {
      expect(NotificationModel.fromJson({'id': 'a', 'link': 'https://evil.test'}).link, isNull);
      expect(NotificationModel.fromJson({'id': 'a', 'link': '//evil.test'}).link, isNull);
    });

    test('markedRead keeps the entry and sets the read time', () {
      final n = NotificationModel.fromJson({'id': 'a', 'title': 't', 'body': 'b'});
      final read = n.markedRead();
      expect(read.isUnread, isFalse);
      expect(read.title, 't');
    });
  });
}
