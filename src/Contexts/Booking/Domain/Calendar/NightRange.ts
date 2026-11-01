import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { EmptyRange, RangeTooLong } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { countNights, day, nightsBetween } from '@Contexts/Booking/Domain/Calendar/Nights';
import { InvalidDate } from '@Contexts/Booking/Domain/Search/SearchExceptions';

const LONGEST = 365;

/** The nights from a day up to the night before another: at least one, at most 365. */
export class NightRange extends ValueObject<{ from: string; to: string }> {
  static create(from: unknown, to: unknown): IResult<NightRange> {
    const start = day(from);
    if (start === null) return Result.fail(new InvalidDate(from));
    const end = day(to);
    if (end === null) return Result.fail(new InvalidDate(to));
    const count = countNights(start, end);
    if (count < 1) return Result.fail(new EmptyRange(from as string, to as string));
    if (count > LONGEST) return Result.fail(new RangeTooLong(from as string, to as string));
    return Result.ok(new NightRange({ from: from as string, to: to as string }));
  }

  get nights(): string[] {
    return nightsBetween(this.value.from, this.value.to);
  }

  protected equalsValue(a: { from: string; to: string }, b: { from: string; to: string }): boolean {
    return a.from === b.from && a.to === b.to;
  }
}
