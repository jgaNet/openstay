import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidIdempotencyKey } from './BookingExceptions';

/** The key a traveller sends to say "this is the booking I already asked for": 1 to 255 characters, kept as sent. */
export class IdempotencyKey extends ValueObject<string> {
  static from(raw: unknown): IResult<IdempotencyKey> {
    if (typeof raw !== 'string' || raw.length < 1 || raw.length > 255) return Result.fail(new InvalidIdempotencyKey());
    return Result.ok(new IdempotencyKey(raw));
  }

  protected equalsValue(a: string, b: string): boolean {
    return a === b;
  }
}
