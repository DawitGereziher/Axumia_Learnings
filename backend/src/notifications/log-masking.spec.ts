import { maskAddress, maskPhone } from './notifications.service';

describe('addresses in logs (part 32)', () => {
  it('keeps only the last two digits of a phone number', () => {
    expect(maskPhone('+251911223344')).toBe('••••44');
    expect(maskPhone('0911 22 33 44')).toBe('••••44');
    expect(maskPhone('7')).toBe('••');
  });

  it('keeps only the first letter and the domain of an email address', () => {
    expect(maskAddress('abebe.kebede@example.com')).toBe('a•••@example.com');
    expect(maskAddress('not-an-address')).toBe('•••');
  });
});
