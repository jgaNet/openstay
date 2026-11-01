import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { day, nightsBetween } from '@Contexts/Booking/Domain/Calendar/Nights';
import { EmptyStay, InvalidDate } from '@Contexts/Booking/Domain/Search/SearchExceptions';

/**
 * The nights from the check-in to the night before the check-out; at least one.
 * A night is named by the day it starts on.
 */
export class Stay extends ValueObject<{ checkIn: string; checkOut: string }> {
  static create(checkIn: string, checkOut: string): IResult<Stay> {
    const from = day(checkIn);
    if (from === null) return Result.fail(new InvalidDate(checkIn));
    const to = day(checkOut);
    if (to === null) return Result.fail(new InvalidDate(checkOut));
    if (to <= from) return Result.fail(new EmptyStay(checkIn, checkOut));
    return Result.ok(new Stay({ checkIn, checkOut }));
  }

  get nights(): string[] {
    return nightsBetween(this.value.checkIn, this.value.checkOut);
  }

  /** Whether a listing that takes from `minNights` to `maxNights` nights takes this stay. */
  isWithin({ minNights, maxNights }: { minNights: number; maxNights: number }): boolean {
    const length = this.nights.length;
    return length >= minNights && length <= maxNights;
  }

  protected equalsValue(a: { checkIn: string; checkOut: string }, b: { checkIn: string; checkOut: string }): boolean {
    return a.checkIn === b.checkIn && a.checkOut === b.checkOut;
  }
}
