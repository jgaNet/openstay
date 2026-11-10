import { ContactDetails } from './ContactDetails';

const held = (text: string) => ContactDetails.in(text).heldBack();

describe('ContactDetails', () => {
  it('holds back an IBAN, an email address and a phone number, each whole', () => {
    expect(held('Pay FR76 3000 6000 0112 3456 7890 189 now')).toBe('Pay [hidden] now');
    expect(held('Write to anna.b@mail.example.com please')).toBe('Write to [hidden] please');
    expect(held('Call +33 6 12 34 56 78 or 06.12.34.56.78 or 0612345678')).toBe(
      'Call [hidden] or [hidden] or [hidden]',
    );
  });

  it('leaves a date and a plain text as written', () => {
    expect(held('Arriving 2026-12-01 or 2026.12.01, hello')).toBe('Arriving 2026-12-01 or 2026.12.01, hello');
  });
});
