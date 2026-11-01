import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { DAY_MS, dayOf, dayText } from '@Contexts/Booking/Domain/Days';
import { InvalidNightDate, NoNightInRange, TooManyNights } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';

/** A range of nights as it arrived: the first night, and the night after the last one (the end is not a night). */
export interface NightRangeFields {
  from: string;
  to: string;
}

/**
 * The nights from `from` up to the night before `to`: at least one night, at most 365, each a real day written
 * YYYY-MM-DD. Every rule of a range is checked here, once.
 */
export class NightRange extends ValueObject<NightRangeFields> {
  static readonly MAX_NIGHTS = 365;

  static create(raw: NightRangeFields): IResult<NightRange> {
    const from = dayOf(raw.from);
    const to = dayOf(raw.to);
    if (from === undefined || to === undefined) return Result.fail(new InvalidNightDate());

    const nights = (to - from) / DAY_MS;
    if (nights < 1) return Result.fail(new NoNightInRange());
    if (nights > NightRange.MAX_NIGHTS) return Result.fail(new TooManyNights());

    return Result.ok(new NightRange({ from: raw.from, to: raw.to }));
  }

  private constructor(fields: NightRangeFields) {
    super(fields);
  }

  get details(): NightRangeFields {
    return this.value;
  }

  /** Each night of the range, in date order, as YYYY-MM-DD. */
  nights(): string[] {
    const first = dayOf(this.value.from) as number;
    const count = ((dayOf(this.value.to) as number) - first) / DAY_MS;
    return Array.from({ length: count }, (_, index) => dayText(first + index * DAY_MS));
  }

  protected equalsValue(a: NightRangeFields, b: NightRangeFields): boolean {
    return a.from === b.from && a.to === b.to;
  }
}
