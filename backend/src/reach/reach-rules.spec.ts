import { createHmac } from 'crypto';
import {
  localHour,
  megabytes,
  normaliseEthiopianMobile,
  optionFromReply,
  questionText,
  startOfLocalDay,
  verifyWebAppInitData,
} from './reach-rules';

const BOT = '123456:AAAbbbCCCdddEEEfffGGGhhhIIIjjjKKKlll';

function signed(fields: Record<string, string>, token = BOT): string {
  const check = Object.entries(fields)
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

describe('reach rules (phase D)', () => {
  const now = Date.parse('2027-01-04T12:00:00Z');
  const fields = {
    auth_date: String(Math.floor(now / 1000) - 60),
    query_id: 'AAH',
    user: JSON.stringify({ id: 4242, first_name: 'Abebe', username: 'abebe' }),
  };

  it('accepts launch data Telegram signed and reads the user', () => {
    expect(verifyWebAppInitData(signed(fields), BOT, now)).toMatchObject({
      id: 4242,
    });
  });

  it('refuses changed, foreign, old or unsigned launch data', () => {
    const tampered = signed(fields).replace('4242', '4243');
    expect(verifyWebAppInitData(tampered, BOT, now)).toBeNull();
    expect(
      verifyWebAppInitData(signed(fields, '999:other'), BOT, now),
    ).toBeNull();
    const old = {
      ...fields,
      auth_date: String(Math.floor(now / 1000) - 2 * 86400),
    };
    expect(verifyWebAppInitData(signed(old), BOT, now)).toBeNull();
    expect(verifyWebAppInitData('user=%7B%7D', BOT, now)).toBeNull();
    expect(verifyWebAppInitData(signed(fields), '', now)).toBeNull();
  });

  it('reads Ethiopian mobile numbers in their usual forms', () => {
    expect(normaliseEthiopianMobile('0911 234 567')).toBe('+251911234567');
    expect(normaliseEthiopianMobile('+251-911-234567')).toBe('+251911234567');
    expect(normaliseEthiopianMobile('251711234567')).toBe('+251711234567');
    expect(normaliseEthiopianMobile('0111234567')).toBeNull(); // a landline
    expect(normaliseEthiopianMobile('12345')).toBeNull();
  });

  it('uses Addis Ababa hours and days', () => {
    expect(localHour(new Date('2027-01-04T15:30:00Z'))).toBe(18);
    expect(
      startOfLocalDay(new Date('2027-01-04T22:30:00Z')).toISOString(),
    ).toBe('2027-01-04T21:00:00.000Z');
  });

  it('reads letters and numbers as option answers', () => {
    expect(optionFromReply(' b. ', 4)).toBe(1);
    expect(optionFromReply('3', 4)).toBe(2);
    expect(optionFromReply('E', 4)).toBeNull();
    expect(optionFromReply('yes', 2)).toBeNull();
  });

  it('writes questions with lettered options', () => {
    expect(questionText('2 + 2?', ['3', '4'], 'multiple_choice')).toBe(
      '2 + 2?\nA) 3\nB) 4',
    );
    expect(questionText('Is it?', [], 'true_false')).toBe(
      'Is it?\nA) True\nB) False',
    );
  });

  it('estimates the data a lesson costs', () => {
    // Ten minutes at 240p (300 + 64 kbit/s) is about 26.7 MB; sound only about 3.5 MB
    expect(megabytes(600, 364)).toBe(26.7);
    expect(megabytes(600, 48)).toBe(3.5);
  });
});
