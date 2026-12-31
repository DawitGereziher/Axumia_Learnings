import { escapeCsvField, toCsv } from './csv';

describe('CSV escaping', () => {
  it('leaves plain text and numbers alone', () => {
    expect(escapeCsvField('hello')).toBe('hello');
    expect(escapeCsvField(12.5)).toBe('12.5');
    expect(escapeCsvField(-3)).toBe('-3');
    expect(escapeCsvField('-12.50')).toBe('-12.50');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
  });

  it('quotes fields with commas, quotes and line breaks and doubles inner quotes', () => {
    expect(escapeCsvField('a,b')).toBe('"a,b"');
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvField('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvField('line1\r\nline2')).toBe('"line1\r\nline2"');
  });

  it('neutralises formula starts = + - @ tab and CR', () => {
    expect(escapeCsvField('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvField('+251911223344')).toBe("'+251911223344");
    expect(escapeCsvField('-2+3')).toBe("'-2+3");
    expect(escapeCsvField('@cmd')).toBe("'@cmd");
    expect(escapeCsvField('\t=1')).toBe("'\t=1");
    expect(escapeCsvField('=HYPERLINK("http://x","y")')).toBe(
      '"\'=HYPERLINK(""http://x"",""y"")"',
    );
  });

  it('writes dates as ISO text', () => {
    expect(escapeCsvField(new Date('2026-01-02T03:04:05.000Z'))).toBe(
      '2026-01-02T03:04:05.000Z',
    );
  });

  it('builds a document with CRLF rows', () => {
    expect(
      toCsv(
        ['A', 'B'],
        [
          ['x,y', 1],
          ['=1', null],
        ],
      ),
    ).toBe('A,B\r\n"x,y",1\r\n\'=1,\r\n');
  });
});
