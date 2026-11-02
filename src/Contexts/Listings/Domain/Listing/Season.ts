import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { NightSpan, NightSpanFields } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { NightDateInvalid, SeasonalPriceInvalid } from '@Contexts/Listings/Domain/Listing/SeasonalPriceExceptions';

/** The least a seasonal nightly price may be, in cents. */
export const MIN_SEASONAL_PRICE = 100;

/** A season as it is stored or sent: a range of nights and the nightly price for each of them, in cents. */
export interface SeasonFields extends NightSpanFields {
  nightlyPrice: number;
}

/** One night and the price it is charged, in cents. */
export interface NightlyPrice {
  date: string;
  nightlyPrice: number;
}

/**
 * A season: a nightly price for a range of nights, valid by construction (the range is a NightSpan, the price a whole
 * number of cents from 100). A season never overlaps another one of the same listing: see `withSeason`.
 */
export class Season extends ValueObject<SeasonFields> {
  private constructor(value: SeasonFields) {
    super(value);
  }

  static from(raw: SeasonFields): IResult<Season> {
    const span = NightSpan.from(raw);
    if (span.isFailure()) return span;
    if (!Number.isInteger(raw.nightlyPrice) || raw.nightlyPrice < MIN_SEASONAL_PRICE) {
      return Result.fail(new SeasonalPriceInvalid({ nightlyPrice: raw.nightlyPrice }));
    }
    return Result.ok(new Season({ from: span.data.from, to: span.data.to, nightlyPrice: raw.nightlyPrice }));
  }

  get from(): string {
    return this.value.from;
  }

  get to(): string {
    return this.value.to;
  }

  get nightlyPrice(): number {
    return this.value.nightlyPrice;
  }

  span(): NightSpan {
    return NightSpan.from({ from: this.value.from, to: this.value.to }).data as NightSpan;
  }

  /** The parts of this season that lie outside `span`: none when it is inside it, this one when they do not meet. */
  without(span: NightSpan): Season[] {
    const parts: Season[] = [];
    if (this.from < span.from) parts.push(this.part(this.from, minDay(this.to, span.from)));
    if (span.to < this.to) parts.push(this.part(maxDay(this.from, span.to), this.to));
    return parts;
  }

  protected equalsValue(a: SeasonFields, b: SeasonFields): boolean {
    return a.from === b.from && a.to === b.to && a.nightlyPrice === b.nightlyPrice;
  }

  private part(from: string, to: string): Season {
    return new Season({ from, to, nightlyPrice: this.value.nightlyPrice });
  }
}

/**
 * The seasons of a listing with a new one set: the nights the new season shares with an earlier one are the new
 * season's, the earlier one keeps the nights it has outside it. The result is in date order.
 */
export function withSeason(seasons: readonly Season[], season: Season): Season[] {
  return [...seasons.flatMap(earlier => earlier.without(season.span())), season].sort((a, b) =>
    a.from.localeCompare(b.from),
  );
}

/** The seasons of a listing with a range of nights cleared: those nights go back to the listing's nightly price. */
export function withoutNights(seasons: readonly Season[], span: NightSpan): Season[] {
  return seasons.flatMap(season => season.without(span));
}

/**
 * The price of each night of a range: the season's price for a night a season covers, otherwise the listing's
 * nightly price. One entry per night, in date order.
 */
export function nightlyPricesOf(base: number, seasons: readonly SeasonFields[], span: NightSpan): NightlyPrice[] {
  return span.nights().map(date => {
    const season = seasons.find(covering => covering.from <= date && date < covering.to);
    return { date, nightlyPrice: season ? season.nightlyPrice : base };
  });
}

/**
 * The season of one night: the night and the day after it, at its nightly price. Pricing sets many nights this way, each
 * a season of its own, which replaces an earlier season on that night (docs/adr/0047-bulk-nightly-prices.md).
 */
export function seasonOfNight(date: string, nightlyPrice: number): IResult<Season> {
  const day = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(day)) return Result.fail(new NightDateInvalid({ date }));
  const next = new Date(day + 86_400_000).toISOString().slice(0, 10);
  return Season.from({ from: date, to: next, nightlyPrice });
}

function minDay(a: string, b: string): string {
  return a < b ? a : b;
}

function maxDay(a: string, b: string): string {
  return a > b ? a : b;
}
