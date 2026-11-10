import { brokenRule, MAX_COMMENT_LENGTH, MIN_COMMENT_LENGTH } from './rules';

/** A text of `length` characters that breaks no rule: letters and spaces only. */
function clean(length: number): string {
  return 'a'.repeat(length - 1) + 'z';
}

describe('the review rules, checked on a text', () => {
  it('takes a text of 20 to 2,000 characters, counted as written, spaces included', () => {
    expect(MIN_COMMENT_LENGTH).toBe(20);
    expect(MAX_COMMENT_LENGTH).toBe(2000);
    expect(brokenRule(clean(19))).toBe('COMMENT_TOO_SHORT');
    expect(brokenRule(clean(20))).toBeUndefined();
    expect(brokenRule(clean(2000))).toBeUndefined();
    expect(brokenRule(clean(2001))).toBe('COMMENT_TOO_LONG');
    // Spaces count, and so do the spaces at the ends: nothing is trimmed before the count.
    expect(brokenRule(` ${clean(18)} `)).toBeUndefined();
    expect(brokenRule(' '.repeat(19))).toBe('COMMENT_TOO_SHORT');
    expect(brokenRule('')).toBe('COMMENT_TOO_SHORT');
  });

  it('counts characters, not UTF-16 units: an emoji is one character', () => {
    expect(brokenRule('😀'.repeat(19))).toBe('COMMENT_TOO_SHORT');
    expect(brokenRule('😀'.repeat(20))).toBeUndefined();
    expect(brokenRule('😀'.repeat(2001))).toBe('COMMENT_TOO_LONG');
  });

  it('refuses an email address, as request 53 recognises one', () => {
    for (const email of ['anna.b@mail.example.com', 'x_y%z+w-1@ab.co', 'ANNA@EXAMPLE.ORG']) {
      expect(brokenRule(`Write to me at ${email} for the keys, thanks.`)).toBe('CONTACT_DETAILS');
    }
    // Not an email: no dot and two letters after the @, or nothing before it.
    expect(brokenRule('Meet @ noon, the flat is fine and clean.')).toBeUndefined();
    expect(brokenRule('The address is name@host, see the sign.')).toBeUndefined();
  });

  it('refuses a phone number: an optional +, then 9 digits or more, separated by single spaces or dots or none', () => {
    for (const phone of ['+33 6 12 34 56 78', '06.12.34.56.78', '0612345678', '123456789']) {
      expect(brokenRule(`Call ${phone} when you arrive at the flat.`)).toBe('CONTACT_DETAILS');
    }
    // Eight digits are not a phone number, nor are digits split by a double space or a dash.
    expect(brokenRule('The code is 12345678, do not lose it.')).toBeUndefined();
    expect(brokenRule('Ring 06  12 34 56 78 at the door.')).toBeUndefined();
    expect(brokenRule('Ring 06-12-34-56-78 at the door.')).toBeUndefined();
  });

  it('does not take a date for a phone number', () => {
    expect(brokenRule('Checked in on 2026-12-01 and left on 2026-12-04, all fine.')).toBeUndefined();
  });

  it('refuses a link: http://, https:// or www., whatever its case', () => {
    for (const link of [
      'http://example.com',
      'https://example.com/x',
      'www.example.com',
      'HTTPS://EXAMPLE.COM',
      'WwW.x.org',
    ]) {
      expect(brokenRule(`Have a look at ${link} for the view.`)).toBe('LINK');
    }
    expect(brokenRule('The site is example dot com, nothing more here.')).toBeUndefined();
  });

  it('names the first rule broken, in the order COMMENT_TOO_SHORT, COMMENT_TOO_LONG, CONTACT_DETAILS, LINK', () => {
    expect(brokenRule('www.x.org')).toBe('COMMENT_TOO_SHORT');
    expect(brokenRule(`${'x'.repeat(2000)} www.x.org`)).toBe('COMMENT_TOO_LONG');
    expect(brokenRule('Call 0612345678 or see www.example.com for more info.')).toBe('CONTACT_DETAILS');
    expect(brokenRule('See www.example.com for the view and the beach nearby.')).toBe('LINK');
  });
});
