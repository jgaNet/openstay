import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { DAY_MS, nightsFrom, parseDay } from '@Contexts/Booking/Domain/Night';

import { InvalidNightRange } from './CalendarExceptions';

export interface NightRangeDetails {
  /** The first night, YYYY-MM-DD. */
  from: string;
  /** The day after the last night, YYYY-MM-DD: the range is the nights before it. */
  to: string;
}

/** A range of nights, validated as a whole: from a day to a later one, at least 1 night and at most 365. */
export class NightRange extends ValueObject<NightRangeDetails> {
  static readonly NIGHTS_MAX = 365;

  static create(raw: { from: unknown; to: unknown }): IResult<NightRange> {
    const from = parseDay(raw.from);
    const to = parseDay(raw.to);
    if (!from || !to) return Result.fail(new InvalidNightRange(raw.from, raw.to));

    const nights = (to.getTime() - from.getTime()) / DAY_MS;
    if (nights < 1 || nights > NightRange.NIGHTS_MAX) return Result.fail(new InvalidNightRange(raw.from, raw.to));
    return Result.ok(new NightRange({ from: raw.from as string, to: raw.to as string }));
  }

  /** The nights of the range, each written YYYY-MM-DD, in date order. */
  nights(): string[] {
    const from = parseDay(this.value.from) as Date;
    const to = parseDay(this.value.to) as Date;
    return nightsFrom(from, (to.getTime() - from.getTime()) / DAY_MS);
  }

  protected equalsValue(a: NightRangeDetails, b: NightRangeDetails): boolean {
    return a.from === b.from && a.to === b.to;
  }
}
