import {
  TrackError,
  cleanCueText,
  cleanTranscript,
  formatTimestamp,
  meetsMediaAlternative,
  parseCaptionFile,
  parseSubRip,
  parseTimestamp,
  parseWebVtt,
  plainCueText,
  toPlainCues,
  toWebVtt,
} from './text-track';
import { decodeText } from './text-tracks.service';
import {
  isLanguageTag,
  isSupportedLocale,
  isValidTimeZone,
} from '../common/i18n/locales';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof TrackError ? e.code : 'OTHER';
  }
  return 'NONE';
};

describe('WebVTT', () => {
  it('reads cues, ids, settings and skips NOTE and STYLE blocks', () => {
    const cues = parseWebVtt(
      '\uFEFFWEBVTT - lesson one\r\nKind: captions\r\n\r\nNOTE written by hand\r\n\r\nSTYLE\r\n::cue { color: red }\r\n\r\nintro\r\n00:01.000 --> 00:04.500 align:start line:90% bogus:1\r\n<v Teacher>Welcome</v> to <b>Axumia</b>\r\n\r\n01:00:00.000 --> 01:00:02.000\r\nSecond\r\n',
    );
    expect(cues).toEqual([
      {
        id: 'intro',
        startMs: 1000,
        endMs: 4500,
        settings: 'align:start line:90%',
        text: '<v Teacher>Welcome</v> to <b>Axumia</b>',
      },
      { startMs: 3_600_000, endMs: 3_602_000, text: 'Second' },
    ]);
  });

  it('refuses files that are not WebVTT, have bad times or no cues', () => {
    expect(code(() => parseWebVtt('1\n00:00:01,000 --> 00:00:02,000\nx'))).toBe(
      'NOT_WEBVTT',
    );
    expect(
      code(() => parseWebVtt('WEBVTT\n\n00:02.000 --> 00:01.000\nx')),
    ).toBe('BAD_TIMING');
    expect(
      code(() => parseWebVtt('WEBVTT\n\n00:61.000 --> 01:01.000\nx')),
    ).toBe('BAD_TIMING');
    expect(code(() => parseWebVtt('WEBVTT\n\nid only\nno timing'))).toBe(
      'BAD_TIMING',
    );
    expect(code(() => parseWebVtt('WEBVTT\n\nNOTE nothing else'))).toBe(
      'NO_CUES',
    );
  });

  it('limits cue length', () => {
    const long = 'x'.repeat(1001);
    expect(
      code(() => parseWebVtt(`WEBVTT\n\n00:00.000 --> 00:01.000\n${long}`)),
    ).toBe('CUE_TOO_LONG');
  });

  it('strips unknown tags and control characters but keeps allowed ones', () => {
    expect(
      cleanCueText(
        '<script>alert(1)</script><i>ok</i>\u0007 <c.yellow>hi</c> <00:00:01.000>a --> b\n\n<img src=x onerror=1>',
      ),
    ).toBe('alert(1)<i>ok</i> <c.yellow>hi</c> <00:00:01.000>a → b');
  });

  it('writes normalised WebVTT that reads back the same', () => {
    const cues = parseCaptionFile(
      'WEBVTT\n\n00:00:05.000 --> 00:00:06.000\nlater\n\n00:00:01.000 --> 00:00:02.000 position:10%\nfirst',
    );
    const vtt = toWebVtt(cues);
    expect(
      vtt.startsWith(
        'WEBVTT\n\n00:00:01.000 --> 00:00:02.000 position:10%\nfirst',
      ),
    ).toBe(true);
    expect(parseWebVtt(vtt)).toHaveLength(2);
  });
});

describe('SubRip', () => {
  it('converts .srt with commas, indexes and font tags', () => {
    const cues = parseSubRip(
      '1\r\n00:00:01,000 --> 00:00:02,500\r\n<font color="#fff">Hello</font>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000 X1:10 X2:20\r\n{\\an8}<i>World</i>\r\n',
    );
    expect(cues).toEqual([
      { startMs: 1000, endMs: 2500, text: 'Hello' },
      { startMs: 3000, endMs: 4000, text: '<i>World</i>' },
    ]);
    expect(
      parseCaptionFile('1\n00:00:01,000 --> 00:00:02,000\nhi'),
    ).toHaveLength(1);
  });

  it('refuses a block with no timing line', () => {
    expect(code(() => parseSubRip('1\nhello'))).toBe('BAD_TIMING');
  });
});

describe('helpers', () => {
  it('parses and formats timestamps', () => {
    expect(parseTimestamp('01:02:03.004')).toBe(3_723_004);
    expect(parseTimestamp('02:03,004')).toBe(123_004);
    expect(parseTimestamp('2:03.004')).toBeNull();
    expect(parseTimestamp('25:00:00.001')).toBeNull();
    expect(formatTimestamp(3_723_004)).toBe('01:02:03.004');
  });

  it('gives plain cues in seconds with tags and entities removed', () => {
    expect(
      toPlainCues([
        { startMs: 1500, endMs: 3000, text: '<b>A &amp; B</b> &lt;3' },
      ]),
    ).toEqual([{ start: 1.5, end: 3, text: 'A & B <3' }]);
    expect(plainCueText('<v Ann>Hi</v>')).toBe('Hi');
  });

  it('cleans transcripts and refuses empty ones', () => {
    expect(cleanTranscript('  Line one  \r\n\r\n\r\n\r\nLine two\u0001')).toBe(
      'Line one\n\nLine two',
    );
    expect(code(() => cleanTranscript(' \n '))).toBe('EMPTY_TRANSCRIPT');
  });

  it('decodes UTF-8 and UTF-16 and refuses other bytes', () => {
    expect(decodeText(Buffer.from('ሰላም', 'utf8'))).toBe('ሰላም');
    const utf16 = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('WEBVTT', 'utf16le'),
    ]);
    expect(decodeText(utf16).replace(/^\uFEFF/, '')).toBe('WEBVTT');
    expect(code(() => decodeText(Buffer.from([0xc3, 0x28])))).toBe('NOT_UTF8');
  });

  it('knows which lessons need captions or a transcript', () => {
    expect(meetsMediaAlternative('youtube', [])).toBe(false);
    expect(meetsMediaAlternative('video', ['subtitles'])).toBe(false);
    expect(meetsMediaAlternative('video', ['captions'])).toBe(true);
    expect(meetsMediaAlternative('audio', ['transcript'])).toBe(true);
    expect(meetsMediaAlternative('audio', ['captions'])).toBe(true);
    expect(meetsMediaAlternative('text', [])).toBe(true);
    expect(meetsMediaAlternative('pdf', [])).toBe(true);
  });
});

describe('locale rules', () => {
  it('accepts supported interface languages only', () => {
    expect(isSupportedLocale('am')).toBe(true);
    expect(isSupportedLocale('ar')).toBe(true);
    expect(isSupportedLocale('zz')).toBe(false);
    expect(isSupportedLocale(null)).toBe(false);
  });

  it('accepts well-formed language tags for tracks', () => {
    expect(isLanguageTag('en')).toBe(true);
    expect(isLanguageTag('pt-BR')).toBe(true);
    expect(isLanguageTag('zh-Hant-TW')).toBe(true);
    expect(isLanguageTag('es-419')).toBe(true);
    expect(isLanguageTag('english')).toBe(false);
    expect(isLanguageTag('en_US')).toBe(false);
    expect(isLanguageTag('<b>')).toBe(false);
  });

  it('accepts IANA zones and refuses offsets and junk', () => {
    expect(isValidTimeZone('Africa/Addis_Ababa')).toBe(true);
    expect(isValidTimeZone('America/Argentina/Buenos_Aires')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('+03:00')).toBe(false);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('x'.repeat(65))).toBe(false);
  });
});
