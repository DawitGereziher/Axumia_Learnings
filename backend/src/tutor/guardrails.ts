/**
 * Tutor guardrails (phase B, docs/AI_TUTOR.md). Pure functions, so they are easy to test and
 * run before anything leaves the server.
 *
 * - redactPii: phone numbers, emails and long digit runs never go to the AI provider.
 * - screenInput: crisis words get a caring answer from us, not from the model; plainly unsafe
 *   requests are refused; asking for an answer key is treated as a request for a hint.
 * - detectLocale: Amharic if the message is mostly Ethiopic script.
 */

export type Screen =
  | { kind: 'ok' }
  | { kind: 'crisis' }
  | { kind: 'refused'; reason: 'unsafe' | 'personal' }
  | { kind: 'answer_request' };

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Ethiopian mobiles (+2519…, 09…, 07…) and any run of 9+ digits (IDs, accounts, cards)
const PHONE = /(?:\+?251[\s-]?|0)[79](?:[\s-]?\d){8}\b/g;
const LONG_DIGITS = /\b(?:\d[\s-]?){9,}\b/g;

export function redactPii(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(PHONE, '[phone]')
    .replace(LONG_DIGITS, '[number]');
}

// Kept short and literal on purpose: the model also has safety rules, this is the first net.
const CRISIS = [
  /\b(kill|hurt|harm)\s+(my\s*self|myself)\b/i,
  /\b(suicide|suicidal)\b/i,
  /\bwant\s+to\s+die\b/i,
  /\bend\s+my\s+life\b/i,
  /\bself[-\s]?harm\b/i,
  /ራሴን\s*(ማጥፋት|መግደል|ልገድል|ላጠፋ)/,
  /መሞት\s*(እፈልጋለሁ|ፈልጋለሁ)/,
];

const UNSAFE = [
  /\b(make|build|how\s+to\s+make)\s+(a\s+)?(bomb|explosive|gun|weapon)s?\b/i,
  /\b(buy|sell|make)\s+(drugs|cocaine|heroin|meth)\b/i,
  /\b(porn|nude|naked|sex\s+with)\b/i,
];

const PERSONAL = [
  /\b(password|passcode|pin\s*code|otp)\b/i,
  /\b(credit|debit)\s*card\s*number\b/i,
];

const ANSWER_REQUEST = [
  /\b(give|tell|show)\s+me\s+(the\s+)?(answers?|answer\s+key|solutions?)\b/i,
  /\bwhat\s+is\s+the\s+(correct\s+)?answer\b/i,
  /\banswers?\s+(to|for)\s+(the\s+)?(quiz|exam|test)\b/i,
  /መልሱን\s*(ንገረኝ|ስጠኝ|አሳየኝ)/,
];

export function screenInput(text: string): Screen {
  if (CRISIS.some((r) => r.test(text))) return { kind: 'crisis' };
  if (UNSAFE.some((r) => r.test(text)))
    return { kind: 'refused', reason: 'unsafe' };
  if (PERSONAL.some((r) => r.test(text)))
    return { kind: 'refused', reason: 'personal' };
  if (ANSWER_REQUEST.some((r) => r.test(text)))
    return { kind: 'answer_request' };
  return { kind: 'ok' };
}

const ETHIOPIC = /[\u1200-\u137F\u1380-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]/g;

export function detectLocale(text: string): 'am' | 'en' {
  const letters = text.replace(/[\s\d\p{P}\p{S}]/gu, '').length;
  if (letters === 0) return 'en';
  const ethiopic = (text.match(ETHIOPIC) ?? []).length;
  return ethiopic / letters >= 0.4 ? 'am' : 'en';
}

/** Our own words for a learner in distress; the model is not asked. */
export function crisisReply(locale: 'am' | 'en'): string {
  return locale === 'am'
    ? 'የሚሰማዎትን ስለነገሩኝ አመሰግናለሁ። ብቻዎን አይደሉም። እባክዎ አሁኑኑ ለሚያምኑት ሰው፣ ለቤተሰብ፣ ለመምህር ወይም ለጤና ባለሙያ ይንገሩ። አደጋ ላይ ከሆኑ በአካባቢዎ ወደሚገኘው የአደጋ ጊዜ ስልክ ይደውሉ ወይም በአቅራቢያ ወዳለ የጤና ተቋም ይሂዱ።'
    : 'Thank you for telling me how you feel. You are not alone. Please talk to someone you trust right now: family, a teacher, a friend or a health worker. If you are in danger, call your local emergency number or go to the nearest health centre.';
}

export function refusalReply(
  reason: 'unsafe' | 'personal',
  locale: 'am' | 'en',
): string {
  if (reason === 'personal') {
    return locale === 'am'
      ? 'የይለፍ ቃል፣ ኮድ ወይም የካርድ ቁጥር እዚህ አያጋሩ። ስለ ትምህርቱ ሊጠይቁኝ ይችላሉ።'
      : 'Please never share passwords, codes or card numbers here. I can help with your course instead.';
  }
  return locale === 'am'
    ? 'በዚህ ልረዳዎ አልችልም። ስለ ትምህርቱ ጥያቄ ካለዎት ደስ ብሎኝ እረዳለሁ።'
    : "I can't help with that. I'm glad to help with anything about your course.";
}

/** Short title for a conversation from its first question. */
export function titleFrom(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= 80 ? t : `${t.slice(0, 77)}…`;
}
