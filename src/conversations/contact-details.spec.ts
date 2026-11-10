import { holdBack } from './contact-details';

describe('holding back contact details', () => {
  it('replaces an IBAN whole, with single spaces between its characters, and a compact one too', () => {
    expect(holdBack('Pay to FR76 3000 6000 0112 3456 7890 189 please')).toBe('Pay to [hidden] please');
    expect(holdBack('Pay to DE89370400440532013000.')).toBe('Pay to [hidden].');
  });

  it('replaces an email address whole, whatever its characters', () => {
    expect(holdBack('write to anna.b@mail.example.com now')).toBe('write to [hidden] now');
    expect(holdBack('x+y%z_1-2@sub-domain.co')).toBe('[hidden]');
    expect(holdBack('mail anna@mail.example.com.')).toBe('mail [hidden].');
  });

  it('replaces a phone number whole, in each of the forms it takes', () => {
    expect(holdBack('call +33 6 12 34 56 78 today')).toBe('call [hidden] today');
    expect(holdBack('call 06.12.34.56.78 today')).toBe('call [hidden] today');
    expect(holdBack('call 0612345678 today')).toBe('call [hidden] today');
  });

  it('leaves a date as it was, and a number of fewer than nine digits', () => {
    expect(holdBack('arrive 2026-12-01 or 2026.12.01.')).toBe('arrive 2026-12-01 or 2026.12.01.');
    expect(holdBack('code 12345678 and 1 2 3 4 5 6 7 8')).toBe('code 12345678 and 1 2 3 4 5 6 7 8');
  });

  it('holds back the IBANs first, then the email addresses, then the phone numbers in what is left', () => {
    expect(holdBack('ref anna1234567890@mail.example.com')).toBe('ref [hidden]');
    expect(holdBack('a@b.com or 0612345678, IBAN FR76 3000 6000 0112 3456 7890 189')).toBe(
      '[hidden] or [hidden], IBAN [hidden]',
    );
  });

  it('answers text with nothing to hide as it was', () => {
    const text = 'Is parking available? Arriving at 18:30, 2 guests.';
    expect(holdBack(text)).toBe(text);
    expect(holdBack('')).toBe('');
  });
});
