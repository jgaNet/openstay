import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { EmptyStay, InvalidDate } from '@Contexts/Booking/Domain/Search/SearchExceptions';

const DAY = 24 * 60 * 60 * 1000;

/** A calendar day `YYYY-MM-DD` as midnight UTC, or null when it is not one (2026-02-30 is not). */
function day(text: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const time = Date.parse(`${text}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== text ? null : time;
}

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
    const nights: string[] = [];
    const to = day(this.value.checkOut)!;
    for (let night = day(this.value.checkIn)!; night < to; night += DAY) {
      nights.push(new Date(night).toISOString().slice(0, 10));
    }
    return nights;
  }

  protected equalsValue(a: { checkIn: string; checkOut: string }, b: { checkIn: string; checkOut: string }): boolean {
    return a.checkIn === b.checkIn && a.checkOut === b.checkOut;
  }
}
