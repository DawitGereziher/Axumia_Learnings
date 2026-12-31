import type { Formats } from 'next-intl';
import type { CalendarId } from './locales';

/**
 * Named formats used across the app, so every date reads the same way. The calendar is
 * the reader's choice (Ethiopian or Gregorian); Intl does the conversion (phase 6, N-04).
 */
export function formatsFor(calendar: CalendarId): Formats {
  return {
    dateTime: {
      date: { dateStyle: 'medium', calendar },
      dateLong: { dateStyle: 'long', calendar },
      dateShort: { dateStyle: 'short', calendar },
      dateTime: { dateStyle: 'medium', timeStyle: 'short', calendar },
      weekdayTime: { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', calendar },
      time: { timeStyle: 'short' },
      monthYear: { month: 'long', year: 'numeric', calendar },
    },
    number: {
      percent: { style: 'percent', maximumFractionDigits: 0 },
      compact: { notation: 'compact', maximumFractionDigits: 1 },
      decimal: { maximumFractionDigits: 2 },
      // Prices are in Ethiopian birr. The locale decides the symbol and digit grouping.
      etb: { style: 'currency', currency: 'ETB', minimumFractionDigits: 0, maximumFractionDigits: 2 },
    },
  };
}
