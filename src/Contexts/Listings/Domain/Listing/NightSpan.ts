import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  InvalidSeasonDate,
  NoNightInSeason,
  TooManyNightsInSeason,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A range of nights as it arrived: the first night, and the night after the last one (the end is not a night). */
export interface NightSpanFields {
  from: string;
  to: string;
}

function dayOf(text: string): number | undefined {
  if (!DATE.test(text)) return undefined;
  const day = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== text) return undefined;
  return day;
}

/**
 * The nights of a season, or of a price asked for: from `from` up to the night before `to`, at least one night and at
 * most 365, each a real day written YYYY-MM-DD. Listings' own range, as Booking has its own (ADR 19).
 */
export class NightSpan extends ValueObject<NightSpanFields> {
  static readonly MAX_NIGHTS = 365;

  static create(raw: NightSpanFields): IResult<NightSpan> {
    const from = dayOf(raw.from);
    const to = dayOf(raw.to);
    if (from === undefined || to === undefined) return Result.fail(new InvalidSeasonDate());

    const nights = (to - from) / DAY_MS;
    if (nights < 1) return Result.fail(new NoNightInSeason());
    if (nights > NightSpan.MAX_NIGHTS) return Result.fail(new TooManyNightsInSeason());

    return Result.ok(new NightSpan({ from: raw.from, to: raw.to }));
  }

  private constructor(fields: NightSpanFields) {
    super(fields);
  }

  get details(): NightSpanFields {
    return this.value;
  }

  /** Each night of the span, in date order, as YYYY-MM-DD. */
  nights(): string[] {
    const first = dayOf(this.value.from) as number;
    const count = ((dayOf(this.value.to) as number) - first) / DAY_MS;
    return Array.from({ length: count }, (_, index) => new Date(first + index * DAY_MS).toISOString().slice(0, 10));
  }

  protected equalsValue(a: NightSpanFields, b: NightSpanFields): boolean {
    return a.from === b.from && a.to === b.to;
  }
}
