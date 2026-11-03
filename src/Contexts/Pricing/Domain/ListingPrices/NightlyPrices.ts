import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { dayOf, parseDay } from '@Contexts/Pricing/Domain/Night';

import {
  InvalidNight,
  InvalidSeasonalNightlyPrice,
  NightInThePast,
  NightPricedTwice,
  NoNightPriced,
  TooManyNightsPriced,
} from './PricingExceptions';
import { PricedNight, Season } from './SeasonalPrices';

/** One night a host prices in a change, as the request gives it: its day and its price, both still unchecked. */
export interface NightlyPriceEntry {
  date: unknown;
  nightlyPrice: unknown;
}

/**
 * The nights a host prices in one change, validated as a whole: at least one night and at most 366, each night once, none of
 * them past (today is not), each at a price the season floor allows. A change that breaks one rule is refused entirely, and
 * `at` is the moment the change is made, which decides what is past.
 */
export class NightlyPrices extends ValueObject<{ nights: PricedNight[] }> {
  static readonly NIGHTS_MAX = 366;

  static create(raw: NightlyPriceEntry[], at: Date): IResult<NightlyPrices> {
    if (raw.length === 0) return Result.fail(new NoNightPriced());
    if (raw.length > NightlyPrices.NIGHTS_MAX) return Result.fail(new TooManyNightsPriced(raw.length));

    const today = dayOf(at);
    const seen = new Set<string>();
    const nights: PricedNight[] = [];
    for (const each of raw) {
      if (!parseDay(each.date)) return Result.fail(new InvalidNight(each.date));
      const night = each.date as string;
      if (night < today) return Result.fail(new NightInThePast(night));
      if (seen.has(night)) return Result.fail(new NightPricedTwice(night));
      seen.add(night);

      if (!Number.isInteger(each.nightlyPrice) || (each.nightlyPrice as number) < Season.PRICE_MIN) {
        return Result.fail(new InvalidSeasonalNightlyPrice(each.nightlyPrice));
      }
      nights.push({ night, nightlyPrice: each.nightlyPrice as number });
    }
    return Result.ok(new NightlyPrices({ nights: nights.sort((a, b) => (a.night < b.night ? -1 : 1)) }));
  }

  /** The nights in date order, each with the price the host gave it. */
  get nights(): PricedNight[] {
    return this.value.nights.map(each => ({ ...each }));
  }

  protected equalsValue(a: { nights: PricedNight[] }, b: { nights: PricedNight[] }): boolean {
    return (
      a.nights.length === b.nights.length &&
      a.nights.every((each, i) => each.night === b.nights[i].night && each.nightlyPrice === b.nights[i].nightlyPrice)
    );
  }
}
