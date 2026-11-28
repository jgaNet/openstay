import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { parseDay } from '@Contexts/Pricing/Domain/Night';

import { NightRange } from './NightRange';
import { InvalidSeasonalNightlyPrice } from './PricingExceptions';
import { NightlyPrice } from './PricingReadModels';

/** A night the host priced: its day, and the price of that night in cents. */
export interface PricedNight {
  night: string;
  nightlyPrice: number;
}

/**
 * A season: a range of nights and the nightly price the host sets for them, validated as a whole. The price is a whole
 * number of cents, at least 100, as the listing's own nightly price is.
 */
export interface SeasonDetails {
  range: NightRange;
  nightlyPrice: number;
}

export class Season extends ValueObject<SeasonDetails> {
  static readonly PRICE_MIN = 100;

  static create(raw: { from: unknown; to: unknown; nightlyPrice: unknown }): IResult<Season> {
    const range = NightRange.create(raw);
    if (range.isFailure()) return Result.fail(range.error);
    if (!Number.isInteger(raw.nightlyPrice) || (raw.nightlyPrice as number) < Season.PRICE_MIN) {
      return Result.fail(new InvalidSeasonalNightlyPrice(raw.nightlyPrice));
    }
    return Result.ok(new Season({ range: range.data, nightlyPrice: raw.nightlyPrice as number }));
  }

  get range(): NightRange {
    return this.value.range;
  }

  get nightlyPrice(): number {
    return this.value.nightlyPrice;
  }

  protected equalsValue(a: SeasonDetails, b: SeasonDetails): boolean {
    return a.range.equals(b.range) && a.nightlyPrice === b.nightlyPrice;
  }
}

/**
 * The nights a listing prices differently from its nightly price, one price for each night at most. A season sets
 * its nights, replacing whatever the nights had; a clear gives them back to the listing's nightly price. Kept night by
 * night, the rule that a later season replaces an earlier one on the nights they share holds by construction.
 */
export class SeasonalPrices extends ValueObject<{ nights: PricedNight[] }> {
  static unset(): SeasonalPrices {
    return new SeasonalPrices({ nights: [] });
  }

  /** Rebuilds the nights from storage: a night is a day and a price the season would accept, or the store is corrupt. */
  static fromNights(nights: PricedNight[]): SeasonalPrices {
    for (const each of nights) {
      if (!parseDay(each.night) || !Number.isInteger(each.nightlyPrice) || each.nightlyPrice < Season.PRICE_MIN) {
        throw new Error(`A seasonal price holds an invalid night ${each.night}`);
      }
    }
    return new SeasonalPrices({ nights: nights.map(each => ({ ...each })).sort(byNight) });
  }

  /** The prices with the nights of the season set to its price, the earlier price of each night replaced. */
  set(season: Season): SeasonalPrices {
    return this.setNights(season.range.nights().map(night => ({ night, nightlyPrice: season.nightlyPrice })));
  }

  /** The prices with the nights given set to their prices, each earlier price of those nights replaced; the others keep theirs. */
  setNights(nights: PricedNight[]): SeasonalPrices {
    const priced = new Map(this.value.nights.map(each => [each.night, each.nightlyPrice]));
    for (const each of nights) priced.set(each.night, each.nightlyPrice);
    return SeasonalPrices.ofMap(priced);
  }

  /** The prices without the nights of the range: those nights go back to the listing's nightly price. */
  clear(range: NightRange): SeasonalPrices {
    const cleared = new Set(range.nights());
    return new SeasonalPrices({ nights: this.value.nights.filter(each => !cleared.has(each.night)) });
  }

  /** The price of one night: the season's when it is priced, the listing's nightly price when it is not. */
  priceOn(night: string, nightlyPrice: number): number {
    return this.value.nights.find(each => each.night === night)?.nightlyPrice ?? nightlyPrice;
  }

  /** The price of each night of the nights given, in the order given, with the listing's nightly price where unpriced. */
  pricesOf(nights: string[], nightlyPrice: number): NightlyPrice[] {
    return nights.map(date => ({ date, nightlyPrice: this.priceOn(date, nightlyPrice) }));
  }

  /** The nights as they are kept: each night and its price, in date order. */
  get nights(): PricedNight[] {
    return this.value.nights.map(each => ({ ...each }));
  }

  protected equalsValue(a: { nights: PricedNight[] }, b: { nights: PricedNight[] }): boolean {
    return (
      a.nights.length === b.nights.length &&
      a.nights.every((each, i) => each.night === b.nights[i].night && each.nightlyPrice === b.nights[i].nightlyPrice)
    );
  }

  private static ofMap(priced: Map<string, number>): SeasonalPrices {
    return new SeasonalPrices({
      nights: [...priced].map(([night, nightlyPrice]) => ({ night, nightlyPrice })).sort(byNight),
    });
  }
}

const byNight = (a: PricedNight, b: PricedNight) => (a.night < b.night ? -1 : a.night > b.night ? 1 : 0);
