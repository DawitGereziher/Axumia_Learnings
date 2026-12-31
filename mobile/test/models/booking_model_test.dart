import 'package:flutter_test/flutter_test.dart';
import 'package:axumia_learning/models/booking_model.dart';

void main() {
  test('AvailabilitySlotModel reads the session type, seats and price', () {
    final slot = AvailabilitySlotModel.fromJson({
      'id': 's1',
      'starts_at': '2026-12-20T09:00:00Z',
      'ends_at': '2026-12-20T10:00:00Z',
      'session_type': '1-on-many',
      'max_participants': 5,
      'current_participants': 2,
      'price': '300.00',
    });
    expect(slot.sessionType, SessionTypes.oneOnMany);
    expect(slot.maxParticipants, 5);
    expect(slot.seatsLeft, 3);
    expect(slot.isFull, isFalse);
    expect(slot.price, 300.0);
  });

  test('AvailabilitySlotModel defaults to a 1-on-1 slot without a price', () {
    final slot = AvailabilitySlotModel.fromJson({'id': 's2', 'is_booked': true});
    expect(slot.sessionType, SessionTypes.oneOnOne);
    expect(slot.price, isNull);
    expect(slot.isFull, isTrue);
  });

  test('SessionTypes.maxSeats matches the server limits', () {
    expect(SessionTypes.maxSeats(SessionTypes.oneOnOne), 1);
    expect(SessionTypes.maxSeats(SessionTypes.oneOnMany), 5);
    expect(SessionTypes.maxSeats(SessionTypes.groupClass), 20);
  });

  group('BookingModel', () {
    test('reads the tutor, slot times, type and price', () {
      final b = BookingModel.fromJson({
        'id': 'b1',
        'status': 'pending',
        'price_paid': '450',
        'slot': {
          'starts_at': '2026-12-20T09:00:00Z',
          'ends_at': '2026-12-20T10:00:00Z',
          'session_type': 'group-class',
        },
        'instructor': {
          'user': {'first_name': 'Sara', 'last_name': 'T', 'email': 's@example.com'},
        },
      });
      expect(b.otherPartyName, 'Sara T');
      expect(b.sessionType, SessionTypes.groupClass);
      expect(b.pricePaid, 450.0);
      expect(b.startsAt, DateTime.utc(2026, 12, 20, 9));
      expect(b.studentCanCancel, isTrue);
      expect(b.instructorCanAnswer, isTrue);
    });

    test('shows the student in the tutor view', () {
      final b = BookingModel.fromJson({
        'id': 'b2',
        'status': 'confirmed',
        'student': {'first_name': 'Lily', 'last_name': 'M'},
      }, isInstructorView: true);
      expect(b.otherPartyName, 'Lily M');
      expect(b.isConfirmed, isTrue);
      expect(b.studentCanCancel, isFalse);
      expect(b.instructorCanAnswer, isFalse);
    });

    test('status getters', () {
      BookingModel withStatus(String s) => BookingModel.fromJson({'id': 'x', 'status': s});
      expect(withStatus('awaiting_payment').isAwaitingPayment, isTrue);
      expect(withStatus('awaiting_payment').studentCanCancel, isTrue);
      expect(withStatus('completed').isCompleted, isTrue);
      expect(withStatus('cancelled').isCancelled, isTrue);
      expect(withStatus('no_show').isNoShow, isTrue);
    });
  });
}
