import { am, amLayout } from './am';
import { en, enLayout } from './en';
import type {
  Catalog,
  EventParams,
  LayoutStrings,
  NotificationEvent,
  RenderedMessage,
} from './types';
import { EVENT_CATEGORY } from './types';

export * from './types';

/** Languages with written notifications; others get English (docs/TRANSLATION.md). */
const CATALOGS: Record<string, { messages: Catalog; layout: LayoutStrings }> = {
  en: { messages: en, layout: enLayout },
  am: { messages: am, layout: amLayout },
};

/** am-ET → am; anything unknown → en */
export function notificationLocale(locale?: string | null): string {
  const base = (locale ?? '').split(/[-_]/)[0].toLowerCase();
  return base in CATALOGS ? base : 'en';
}

export function isNotificationEvent(type: string): type is NotificationEvent {
  return Object.prototype.hasOwnProperty.call(EVENT_CATEGORY, type);
}

/** Text values are cut, so one long title can't flood an inbox, push or email. */
function trimParams<T extends object>(params: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    out[k] = typeof v === 'string' ? v.slice(0, 300) : v;
  }
  return out as T;
}

export function renderNotification<E extends NotificationEvent>(
  event: E,
  params: EventParams[E],
  locale?: string | null,
): RenderedMessage {
  const { messages } = CATALOGS[notificationLocale(locale)];
  const render = messages[event] as (p: EventParams[E]) => RenderedMessage;
  const message: RenderedMessage = render(trimParams(params));
  return message;
}

export function layoutStrings(locale?: string | null): LayoutStrings {
  return CATALOGS[notificationLocale(locale)].layout;
}

/** A slot time in the reader's time zone (East Africa Time when they haven't set one). */
export function formatSlot(
  iso: string,
  locale?: string | null,
  timeZone?: string | null,
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const zone = timeZone || 'Africa/Addis_Ababa';
  const lang = notificationLocale(locale) === 'am' ? 'am-ET' : 'en-GB';
  let text: string;
  try {
    text = d.toLocaleString(lang, {
      timeZone: zone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    text = d.toLocaleString('en-GB', {
      timeZone: 'Africa/Addis_Ababa',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  }
  return zone === 'Africa/Addis_Ababa' ? `${text} (EAT)` : `${text} (${zone})`;
}

/** Turns an ISO `slot` parameter into a readable time in the reader's language and zone. */
export function localiseParams<P>(
  params: P,
  locale?: string | null,
  timeZone?: string | null,
): P {
  const iso = (v: unknown): v is string =>
    typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v);
  const p = params as { slot?: string; from_slot?: string };
  if (!p || (!iso(p.slot) && !iso(p.from_slot))) return params;
  return {
    ...params,
    ...(iso(p.slot) && { slot: formatSlot(p.slot, locale, timeZone) }),
    ...(iso(p.from_slot) && {
      from_slot: formatSlot(p.from_slot, locale, timeZone),
    }),
  };
}
