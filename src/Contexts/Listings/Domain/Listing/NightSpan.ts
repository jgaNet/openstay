import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  NightDateInvalid,
  NightSpanEmpty,
  NightSpanTooLong,
} from '@Contexts/Listings/Domain/Listing/SeasonalPriceExceptions';

/** The most nights a range of nights may name. */
export const MAX_SPAN_NIGHTS = 365;

const DAY_MS = 86_400_000;

/** A range as the request sent it: from a day, up to the night before another (both YYYY-MM-DD, `to` not a night). */
export interface NightSpanFields {
  from: string;
  to: string;
}

/**
 * A range of nights, valid by construction: `from` is the first night and `to` the day after the last one, both
 * real calendar days, with at least one night and at most 365 of them.
 */
export class NightSpan extends ValueObject<NightSpanFields> {
  private constructor(value: NightSpanFields) {
    super(value);
  }

  static from(raw: NightSpanFields): IResult<NightSpan> {
    const from = dayNumber(raw.from);
    if (from === undefined) return Result.fail(new NightDateInvalid({ date: raw.from }));
    const to = dayNumber(raw.to);
    if (to === undefined) return Result.fail(new NightDateInvalid({ date: raw.to }));

    const count = to - from;
    if (count < 1) return Result.fail(new NightSpanEmpty({ from: raw.from, to: raw.to }));
    if (count > MAX_SPAN_NIGHTS) return Result.fail(new NightSpanTooLong({ nights: count }));
    return Result.ok(new NightSpan({ from: raw.from, to: raw.to }));
  }

  get from(): string {
    return this.value.from;
  }

  get to(): string {
    return this.value.to;
  }

  /** Each night of the range, in date order. */
  nights(): string[] {
    const first = dayNumber(this.value.from) ?? 0;
    const last = dayNumber(this.value.to) ?? 0;
    return Array.from({ length: last - first }, (_, index) => dayOf(first + index));
  }

  protected equalsValue(a: NightSpanFields, b: NightSpanFields): boolean {
    return a.from === b.from && a.to === b.to;
  }
}

/** The day as a number of days since the epoch, or undefined when the text is not a real YYYY-MM-DD. */
function dayNumber(day: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const ms = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(ms) || dayOf(ms / DAY_MS) !== day) return undefined;
  return ms / DAY_MS;
}

function dayOf(days: number): string {
  return new Date(days * DAY_MS).toISOString().slice(0, 10);
}
