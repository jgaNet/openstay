import { IResult, Result } from '@Architecture/Domain';

import { InvalidIban } from './BankDetailsExceptions';

const SHAPE = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/;

/**
 * An IBAN as it is kept: upper-case, without spaces. Spaces are ignored and letters may be in either case; what is left is two letters,
 * two digits, then 11 to 30 letters or digits, and its check digits are right (ISO 7064 mod 97-10): with its first four characters
 * moved to the end and each letter replaced by two digits (`A` = 10 ... `Z` = 35), the number leaves 1 when divided by 97 (ADR 72).
 */
export function parseIban(raw: unknown): IResult<string> {
  if (typeof raw !== 'string') return Result.fail(new InvalidIban(raw));

  const iban = raw.replace(/ /g, '').toUpperCase();
  if (!SHAPE.test(iban) || checkRemainder(iban) !== 1) return Result.fail(new InvalidIban(raw));
  return Result.ok(iban);
}

function checkRemainder(iban: string): number {
  const moved = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const character of moved) {
    const digits = String(parseInt(character, 36));
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder;
}
