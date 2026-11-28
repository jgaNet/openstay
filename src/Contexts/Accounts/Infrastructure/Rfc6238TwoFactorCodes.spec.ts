import { base32Decode, base32Encode } from './Base32';
import { Rfc6238TwoFactorCodes } from './Rfc6238TwoFactorCodes';

/** The RFC 6238 test secret: the ASCII "12345678901234567890", in base32. */
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('base32', () => {
  it('encodes the RFC 4648 example and decodes it back', () => {
    expect(base32Encode(Buffer.from('12345678901234567890'))).toBe(RFC_SECRET);
    expect(base32Decode(RFC_SECRET).toString()).toBe('12345678901234567890');
  });

  it('makes 20 random bytes into the 32 characters of a secret, with no padding', () => {
    expect(base32Encode(Buffer.alloc(20, 0xff))).toMatch(/^[A-Z2-7]{32}$/);
  });
});

describe('Rfc6238TwoFactorCodes', () => {
  const codes = new Rfc6238TwoFactorCodes();

  // The RFC's SHA-1 vectors, eight digits there and the last six here: the time's step is the time over 30 seconds.
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [2000000000, '279037'],
  ])('answers the RFC vector for the time %i seconds from the epoch', (seconds, code) => {
    expect(codes.codeAt(RFC_SECRET, Math.floor(seconds / 30))).toBe(code);
  });
});
