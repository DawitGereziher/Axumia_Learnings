import '../../l10n/app_localizations.dart';
import '../../models/booking_model.dart';

/// The name of a slot's session type in the reader's language.
String sessionTypeLabel(AppLocalizations l10n, String? type) {
  switch (type) {
    case SessionTypes.oneOnMany:
      return l10n.sessionTypeOneOnMany;
    case SessionTypes.groupClass:
      return l10n.sessionTypeGroupClass;
    default:
      return l10n.sessionTypeOneOnOne;
  }
}

/// The name of a booking status in the reader's language.
String bookingStatusLabel(AppLocalizations l10n, String status) {
  switch (status) {
    case 'awaiting_payment':
      return l10n.bookingAwaitingPayment;
    case 'pending':
    case 'requested':
      return l10n.bookingPending;
    case 'confirmed':
      return l10n.bookingConfirmed;
    case 'completed':
      return l10n.bookingCompleted;
    case 'cancelled':
      return l10n.bookingCancelled;
    case 'no_show':
      return l10n.bookingNoShow;
    default:
      return status;
  }
}
