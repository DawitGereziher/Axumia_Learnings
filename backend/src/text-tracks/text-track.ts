/**
 * WebVTT and SubRip parsing for lesson captions (phase 6, X-02).
 *
 * Follows the W3C WebVTT parsing rules closely enough to reject what browsers would
 * reject, and normalises every upload to plain WebVTT: one timing line per cue, known
 * cue settings only and a short list of inline tags.
 */

export const TRACK_KINDS = [
  'captions',
  'subtitles',
  'descriptions',
  'transcript',
] as const;
export type TrackKind = (typeof TRACK_KINDS)[number];

export const TRACK_LIMITS = {
  /** Largest upload accepted, in bytes */
  maxBytes: 2 * 1024 * 1024,
  maxCues: 20_000,
  maxCueChars: 1_000,
  maxTranscriptChars: 400_000,
  /** 24 hours, in milliseconds */
  maxTimeMs: 24 * 60 * 60 * 1000,
};

export interface Cue {
  id?: string;
  startMs: number;
  endMs: number;
  settings?: string;
  text: string;
}

export class TrackError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TIMESTAMP = /^(?:(\d{1,3}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/;
/** Tags WebVTT cue text may carry; anything else is removed. */
const ALLOWED_TAG =
  /^<\/?(?:b|i|u|ruby|rt|c(?:\.[\w-]+)*|v(?:\.[\w-]+)*(?:\s[^<>]{0,100})?|lang(?:\.[\w-]+)*\s[\w-]{1,16})>$|^<\d{1,3}:[0-5]\d:[0-5]\d\.\d{3}>$|^<[0-5]\d:[0-5]\d\.\d{3}>$/;
const SETTING =
  /^(?:vertical:(?:rl|lr)|line:-?\d{1,3}(?:\.\d+)?%?(?:,(?:start|center|end))?|position:\d{1,3}(?:\.\d+)?%(?:,(?:line-left|center|line-right))?|size:\d{1,3}(?:\.\d+)?%|align:(?:start|center|end|left|right)|region:[\w-]{1,32})$/;

export function parseTimestamp(value: string): number | null {
  const m = TIMESTAMP.exec(value.trim());
  if (!m) return null;
  const ms =
    Number(m[1] ?? 0) * 3_600_000 +
    Number(m[2]) * 60_000 +
    Number(m[3]) * 1_000 +
    Number(m[4]);
  return ms <= TRACK_LIMITS.maxTimeMs ? ms : null;
}

export function formatTimestamp(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const f = ms % 1000;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(h)}:${two(m)}:${two(s)}.${String(f).padStart(3, '0')}`;
}

/** Keeps only the inline tags WebVTT allows and drops control characters. */
export function cleanCueText(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/<[^<>]*>/g, (tag) => (ALLOWED_TAG.test(tag) ? tag : ''))
      .replace(/-->/g, '→')
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim() !== '')
      .join('\n')
  );
}

/** Cue text with every tag removed and entities decoded, for transcripts and overlays. */
export function plainCueText(text: string): string {
  return text
    .replace(/<[^<>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, '\u00A0')
    .replace(/&lrm;/g, '‎')
    .replace(/&rlm;/g, '‏')
    .replace(/&amp;/g, '&');
}

function normaliseNewlines(raw: string): string {
  return (
    raw
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      // eslint-disable-next-line no-control-regex
      .replace(/\u0000/g, '�')
  );
}

function parseTiming(
  line: string,
  where: string,
): { startMs: number; endMs: number; settings?: string } {
  const parts = line.split('-->');
  if (parts.length !== 2) {
    throw new TrackError('BAD_TIMING', `${where}: expected "start --> end"`);
  }
  const [startText, rest] = [parts[0].trim(), parts[1].trim()];
  const [endText, ...settingParts] = rest.split(/[ \t]+/);
  const startMs = parseTimestamp(startText);
  const endMs = parseTimestamp(endText ?? '');
  if (startMs === null || endMs === null) {
    throw new TrackError('BAD_TIMING', `${where}: a time is not valid`);
  }
  if (endMs <= startMs) {
    throw new TrackError(
      'BAD_TIMING',
      `${where}: the cue ends before it starts`,
    );
  }
  const settings = settingParts.filter((s) => SETTING.test(s)).join(' ');
  return { startMs, endMs, ...(settings ? { settings } : {}) };
}

function pushCue(cues: Cue[], cue: Cue) {
  if (cues.length >= TRACK_LIMITS.maxCues) {
    throw new TrackError(
      'TOO_MANY_CUES',
      `A track can have at most ${TRACK_LIMITS.maxCues} cues`,
    );
  }
  if (cue.text.length > TRACK_LIMITS.maxCueChars) {
    throw new TrackError(
      'CUE_TOO_LONG',
      `The cue at ${formatTimestamp(cue.startMs)} is longer than ${TRACK_LIMITS.maxCueChars} characters`,
    );
  }
  cues.push(cue);
}

export function parseWebVtt(raw: string): Cue[] {
  const text = normaliseNewlines(raw);
  if (!/^WEBVTT(?:[ \t\n]|$)/.test(text)) {
    throw new TrackError('NOT_WEBVTT', 'A WebVTT file starts with "WEBVTT"');
  }
  const blocks = text.split(/\n{2,}/).slice(1);
  const cues: Cue[] = [];
  let blockNo = 1;
  for (const block of blocks) {
    blockNo++;
    const lines = block.split('\n').filter((l, i) => i > 0 || l.trim() !== '');
    if (lines.length === 0) continue;
    const first = lines[0];
    if (
      /^(NOTE|STYLE|REGION)(?:[ \t]|$)/.test(first) &&
      !first.includes('-->')
    ) {
      continue;
    }
    let i = 0;
    let id: string | undefined;
    if (!first.includes('-->')) {
      id = first.trim().slice(0, 100);
      i = 1;
    }
    if (!lines[i]?.includes('-->')) {
      throw new TrackError(
        'BAD_TIMING',
        `Block ${blockNo}: a cue needs a timing line`,
      );
    }
    const timing = parseTiming(lines[i], `Block ${blockNo}`);
    const body = cleanCueText(lines.slice(i + 1).join('\n'));
    if (body === '') continue;
    pushCue(cues, { ...(id ? { id } : {}), ...timing, text: body });
  }
  if (cues.length === 0) {
    throw new TrackError('NO_CUES', 'The file has no captions in it');
  }
  return cues;
}

export function parseSubRip(raw: string): Cue[] {
  const text = normaliseNewlines(raw).trim();
  const cues: Cue[] = [];
  let blockNo = 0;
  for (const block of text.split(/\n{2,}/)) {
    blockNo++;
    const lines = block.split('\n');
    let i = 0;
    if (/^\d+$/.test(lines[0]?.trim() ?? '')) i = 1;
    if (!lines[i]?.includes('-->')) {
      throw new TrackError(
        'BAD_TIMING',
        `Block ${blockNo}: a subtitle needs a timing line`,
      );
    }
    const timing = parseTiming(
      lines[i].replace(/\s+X1:.*$/i, ''),
      `Block ${blockNo}`,
    );
    const body = cleanCueText(
      lines
        .slice(i + 1)
        .join('\n')
        .replace(/<\/?font[^>]*>/gi, '')
        .replace(/\{\\[^}]*\}/g, ''),
    );
    if (body === '') continue;
    pushCue(cues, { startMs: timing.startMs, endMs: timing.endMs, text: body });
  }
  if (cues.length === 0) {
    throw new TrackError('NO_CUES', 'The file has no subtitles in it');
  }
  return cues;
}

/** Reads WebVTT or SubRip, whichever the file is. */
export function parseCaptionFile(raw: string): Cue[] {
  return /^\uFEFF?WEBVTT/.test(raw) ? parseWebVtt(raw) : parseSubRip(raw);
}

export function toWebVtt(cues: Cue[]): string {
  const sorted = [...cues].sort(
    (a, b) => a.startMs - b.startMs || a.endMs - b.endMs,
  );
  const out = ['WEBVTT', ''];
  for (const cue of sorted) {
    if (cue.id) out.push(cue.id.replace(/-->/g, '→'));
    out.push(
      `${formatTimestamp(cue.startMs)} --> ${formatTimestamp(cue.endMs)}${cue.settings ? ` ${cue.settings}` : ''}`,
    );
    out.push(cue.text, '');
  }
  return out.join('\n');
}

/** A transcript is plain text: control characters removed, paragraphs kept. */
export function cleanTranscript(raw: string): string {
  const text = normaliseNewlines(raw)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text === '') {
    throw new TrackError('EMPTY_TRANSCRIPT', 'The transcript is empty');
  }
  if (text.length > TRACK_LIMITS.maxTranscriptChars) {
    throw new TrackError(
      'TRANSCRIPT_TOO_LONG',
      `A transcript can be at most ${TRACK_LIMITS.maxTranscriptChars} characters`,
    );
  }
  return text;
}

/** Turns cue text into JSON-friendly cues for players that draw captions themselves. */
export function toPlainCues(
  cues: Cue[],
): { start: number; end: number; text: string }[] {
  return cues.map((c) => ({
    start: c.startMs / 1000,
    end: c.endMs / 1000,
    text: plainCueText(c.text),
  }));
}

/** Lesson types that need captions or a transcript before the course can be published. */
export function accessibilityNeed(
  contentType: string,
): 'captions' | 'transcript' | null {
  if (contentType === 'video' || contentType === 'youtube') return 'captions';
  if (contentType === 'audio') return 'transcript';
  return null;
}

/** Whether a lesson's tracks meet WCAG 1.2.1 / 1.2.2 for its type. */
export function meetsMediaAlternative(
  contentType: string,
  kinds: string[],
): boolean {
  const need = accessibilityNeed(contentType);
  if (need === 'captions') return kinds.includes('captions');
  // A captions file carries the full text too, so it serves as the transcript
  if (need === 'transcript')
    return kinds.includes('transcript') || kinds.includes('captions');
  return true;
}
