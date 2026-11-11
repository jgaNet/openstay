import { randomBytes } from 'node:crypto';
import { acceptedStep, base32Decode, base32Encode, codeAt, SECRET_BYTES, stepAt } from './totp';

/** The RFC 6238 test secret: the ASCII of "12345678901234567890". */
const RFC_SECRET = Buffer.from('12345678901234567890', 'ascii');

describe('base32 (RFC 4648, without padding)', () => {
  it.each([
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('encodes %j as %j, and decodes it back', (text, encoded) => {
    expect(base32Encode(Buffer.from(text, 'ascii'))).toBe(encoded);
    expect(base32Decode(encoded).toString('ascii')).toBe(text);
  });

  it('gives a secret of 20 bytes as 32 characters with no padding', () => {
    const secret = base32Encode(randomBytes(SECRET_BYTES));
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(SECRET_BYTES);
  });

  it('gives back the bytes it was given, for any bytes', () => {
    for (let i = 0; i < 50; i++) {
      const bytes = randomBytes(1 + (i % 40));
      expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true);
    }
  });

  it('refuses a character outside the alphabet', () => {
    expect(() => base32Decode('MZ1Q')).toThrow('not base32');
  });
});

describe('the six-digit code (RFC 6238, HMAC-SHA-1)', () => {
  // RFC 6238's table gives eight digits for these times; the six digits are the last six of each.
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('is the code of the time %d, which is step %s of the table', (seconds, code) => {
    expect(codeAt(RFC_SECRET, stepAt(seconds * 1000))).toBe(code);
  });

  it('keeps leading zeros, so it is always six characters', () => {
    expect(codeAt(RFC_SECRET, stepAt(1111111109 * 1000))).toHaveLength(6);
    expect(codeAt(RFC_SECRET, stepAt(1111111109 * 1000)).startsWith('0')).toBe(true);
  });

  it('counts steps of 30 seconds from the Unix epoch', () => {
    expect(stepAt(0)).toBe(0);
    expect(stepAt(29_999)).toBe(0);
    expect(stepAt(30_000)).toBe(1);
    expect(stepAt(59_999)).toBe(1);
  });
});

describe('accepting a code', () => {
  const now = 1_700_000_000_000;
  const step = stepAt(now);
  const codeOf = (s: number) => codeAt(RFC_SECRET, s);

  it('accepts the code of the current step, and of the step just before or just after', () => {
    expect(acceptedStep(RFC_SECRET, codeOf(step), null, now)).toBe(step);
    expect(acceptedStep(RFC_SECRET, codeOf(step - 1), null, now)).toBe(step - 1);
    expect(acceptedStep(RFC_SECRET, codeOf(step + 1), null, now)).toBe(step + 1);
  });

  it('refuses the code of a step two away either side', () => {
    expect(acceptedStep(RFC_SECRET, codeOf(step - 2), null, now)).toBeUndefined();
    expect(acceptedStep(RFC_SECRET, codeOf(step + 2), null, now)).toBeUndefined();
  });

  it('refuses a code of the same step or an earlier one than the last accepted', () => {
    expect(acceptedStep(RFC_SECRET, codeOf(step), step, now)).toBeUndefined();
    expect(acceptedStep(RFC_SECRET, codeOf(step - 1), step, now)).toBeUndefined();
    expect(acceptedStep(RFC_SECRET, codeOf(step + 1), step, now)).toBe(step + 1);
  });

  it('refuses anything that is not the code, including a code with the wrong length', () => {
    expect(acceptedStep(RFC_SECRET, '12345', null, now)).toBeUndefined();
    expect(acceptedStep(RFC_SECRET, '1234567', null, now)).toBeUndefined();
    expect(acceptedStep(RFC_SECRET, '', null, now)).toBeUndefined();
  });
});
