import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidSeasonalPrice } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { NightSpan } from '@Contexts/Listings/Domain/Listing/NightSpan';

/** One season: a nightly price for the nights from `from` up to the night before `to`. */
export interface SeasonFields {
  from: string;
  to: string;
  nightlyPrice: number;
}

/** A night and the price it is let at. */
export interface NightPrice {
  date: string;
  nightlyPrice: number;
}

/**
 * The seasons of a listing: the nights whose price is not the listing's nightly price, kept as separate ranges in date
 * order. A later season replaces an earlier one on the nights they share, and clearing a range gives its nights back to
 * the listing's nightly price (ADR 19). Every change gives a new value.
 */
export class SeasonalPrices extends ValueObject<SeasonFields[]> {
  static none(): SeasonalPrices {
    return new SeasonalPrices([]);
  }

  /** The seasons as stored: ranges that do not share a night, each at a price a season may have. */
  static create(seasons: SeasonFields[]): IResult<SeasonalPrices> {
    const sorted = seasons.map(season => ({ ...season })).sort((a, b) => (a.from < b.from ? -1 : 1));
    for (const [index, season] of sorted.entries()) {
      if (NightSpan.create(season).isFailure()) return Result.fail(new InvalidSeasonalPrice());
      if (!isPrice(season.nightlyPrice)) return Result.fail(new InvalidSeasonalPrice());
      if (index > 0 && sorted[index - 1].to > season.from) return Result.fail(new InvalidSeasonalPrice());
    }
    return Result.ok(new SeasonalPrices(sorted));
  }

  private constructor(seasons: SeasonFields[]) {
    super(seasons);
  }

  get details(): SeasonFields[] {
    return this.value.map(season => ({ ...season }));
  }

  /** These seasons with the nights of the span priced at `nightlyPrice`, or a refusal when the price is not allowed. */
  set(span: NightSpan, nightlyPrice: number): IResult<SeasonalPrices> {
    if (!isPrice(nightlyPrice)) return Result.fail(new InvalidSeasonalPrice());
    const { from, to } = span.details;
    const rest = cut(this.value, from, to);
    return Result.ok(
      new SeasonalPrices([...rest, { from, to, nightlyPrice }].sort((a, b) => (a.from < b.from ? -1 : 1))),
    );
  }

  /** These seasons without the nights of the span. */
  clear(span: NightSpan): SeasonalPrices {
    return new SeasonalPrices(cut(this.value, span.details.from, span.details.to));
  }

  /** The price of one night: its season's, or the listing's nightly price. */
  priceOn(night: string, nightlyPrice: number): number {
    return this.value.find(season => season.from <= night && night < season.to)?.nightlyPrice ?? nightlyPrice;
  }

  /** The price of each night of the span, in date order. */
  pricesOf(nights: string[], nightlyPrice: number): NightPrice[] {
    return nights.map(date => ({ date, nightlyPrice: this.priceOn(date, nightlyPrice) }));
  }

  protected equalsValue(a: SeasonFields[], b: SeasonFields[]): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
  }
}

function isPrice(value: number): boolean {
  return Number.isInteger(value) && value >= ListingDescription.NIGHTLY_PRICE_MIN;
}

/** The seasons with the nights from `from` up to `to` taken out: a season that crosses the edge is cut in two. */
function cut(seasons: SeasonFields[], from: string, to: string): SeasonFields[] {
  return seasons.flatMap(season => {
    if (season.to <= from || season.from >= to) return [season];
    const kept: SeasonFields[] = [];
    if (season.from < from) kept.push({ ...season, to: from });
    if (season.to > to) kept.push({ ...season, from: to });
    return kept;
  });
}
