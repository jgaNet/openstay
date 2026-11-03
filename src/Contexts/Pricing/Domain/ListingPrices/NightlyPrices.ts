import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  InvalidNightlyPrices,
  NightGivenTwice,
  NightInThePast,
} from '@Contexts/Pricing/Domain/ListingPrices/PricingExceptions';

/** A night of a listing and the price it is let at, in cents. */
export interface NightPriceFields {
  /** The night, as YYYY-MM-DD. */
  date: string;
  nightlyPrice: number;
}

/**
 * The prices a host gives to some nights of a listing, each a season of one night (feature 45): from 1 to 366 nights, each given
 * once, none before today, each at 100 cents or more. One night refused refuses them all.
 */
export class NightlyPrices extends ValueObject<NightPriceFields[]> {
  static readonly MAX_NIGHTS = 366;
  static readonly MIN_PRICE = 100;

  /** The nights as the host gives them, refused as a whole when one of them is not allowed on `today` (YYYY-MM-DD). */
  static create(nights: NightPriceFields[], today: string): IResult<NightlyPrices> {
    if (nights.length === 0) return Result.fail(new InvalidNightlyPrices());
    const checked = NightlyPrices.check(nights);
    if (checked.isFailure()) return checked;
    if (checked.data.value.some(night => night.date < today)) return Result.fail(new NightInThePast());
    return checked;
  }

  /** Rebuilds the nights from storage, whatever the day it is now: throws on corrupted data. */
  static fromSnapshot(nights: NightPriceFields[]): NightlyPrices {
    const checked = NightlyPrices.check(nights, Number.MAX_SAFE_INTEGER);
    if (checked.isFailure()) throw new Error('The stored nightly prices are corrupted');
    return checked.data;
  }

  static none(): NightlyPrices {
    return new NightlyPrices([]);
  }

  private static check(nights: NightPriceFields[], max = NightlyPrices.MAX_NIGHTS): IResult<NightlyPrices> {
    if (nights.length > max) return Result.fail(new InvalidNightlyPrices());
    const seen = new Set<string>();
    for (const { date, nightlyPrice } of nights) {
      if (!isDate(date)) return Result.fail(new InvalidNightlyPrices());
      if (!Number.isSafeInteger(nightlyPrice) || nightlyPrice < NightlyPrices.MIN_PRICE) {
        return Result.fail(new InvalidNightlyPrices());
      }
      if (seen.has(date)) return Result.fail(new NightGivenTwice());
      seen.add(date);
    }
    const sorted = nights.map(({ date, nightlyPrice }) => ({ date, nightlyPrice })).sort(byDate);
    return Result.ok(new NightlyPrices(sorted));
  }

  private constructor(nights: NightPriceFields[]) {
    super(nights);
  }

  get details(): NightPriceFields[] {
    return this.value.map(night => ({ ...night }));
  }

  /** These nights, with the ones given replacing what these said for the same nights. */
  with(given: NightlyPrices): NightlyPrices {
    const merged = new Map(this.value.map(night => [night.date, night.nightlyPrice]));
    for (const night of given.value) merged.set(night.date, night.nightlyPrice);
    return new NightlyPrices([...merged].map(([date, nightlyPrice]) => ({ date, nightlyPrice })).sort(byDate));
  }

  /** The nights asked for that have a price of their own, in date order. */
  of(dates: string[]): NightPriceFields[] {
    const asked = new Set(dates);
    return this.details.filter(night => asked.has(night.date));
  }

  protected equalsValue(a: NightPriceFields[], b: NightPriceFields[]): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
  }
}

function byDate(a: NightPriceFields, b: NightPriceFields): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
}

/** A real calendar day written YYYY-MM-DD. */
function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
