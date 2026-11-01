import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { dayAfter, dayOf, nightsBetween } from '@Contexts/Booking/Domain/Day';
import {
  NightDateInvalid,
  RangeHasNoNight,
  RangeTooLong,
} from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';

/** The most nights a range may name, in one change or one read of a calendar. */
export const MAX_RANGE_NIGHTS = 365;

/** A range as the request sent it: from a day, up to the night before another; whether each day is allowed is the range's to say. */
export interface NightRangeFields {
  from: string;
  to: string;
}

export interface NightRangeValue {
  from: string;
  to: string;
  nights: string[];
}

/**
 * A range of nights, valid by construction: from a day up to the night before another (both YYYY-MM-DD), with at
 * least one night and at most 365 of them. Its nights are listed in date order.
 */
export class NightRange extends ValueObject<NightRangeValue> {
  private constructor(value: NightRangeValue) {
    super(value);
  }

  static from(raw: NightRangeFields): IResult<NightRange> {
    const from = dayOf(raw.from);
    if (!from) return Result.fail(new NightDateInvalid({ date: raw.from }));
    const to = dayOf(raw.to);
    if (!to) return Result.fail(new NightDateInvalid({ date: raw.to }));

    const count = nightsBetween(from, to);
    if (count < 1) return Result.fail(new RangeHasNoNight({ from, to }));
    if (count > MAX_RANGE_NIGHTS) return Result.fail(new RangeTooLong({ nights: count }));

    const nights = Array.from({ length: count }, (_, index) => dayAfter(from, index));
    return Result.ok(new NightRange({ from, to, nights }));
  }

  get from(): string {
    return this.value.from;
  }

  get to(): string {
    return this.value.to;
  }

  get nights(): string[] {
    return this.value.nights;
  }

  protected equalsValue(a: NightRangeValue, b: NightRangeValue): boolean {
    return a.from === b.from && a.to === b.to;
  }
}
