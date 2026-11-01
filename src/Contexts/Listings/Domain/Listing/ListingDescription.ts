import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  InvalidCapacity,
  InvalidCity,
  InvalidCleaningFee,
  InvalidTitle,
  NightlyPriceTooLow,
  UnknownCancellationPolicy,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';

export type CancellationPolicy = 'flexible' | 'moderate' | 'strict';
export const CANCELLATION_POLICIES: readonly CancellationPolicy[] = ['flexible', 'moderate', 'strict'];

/** What a host says of a place; prices are whole cents. */
export type ListingDescriptionValue = {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
};

const isWhole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/**
 * Everything the host describes of a listing, replaced as a whole. Valid from the moment it exists:
 * every rule on a value is here, so drafting, describing and rebuilding from storage run the same checks.
 */
export class ListingDescription extends ValueObject<ListingDescriptionValue> {
  private constructor(value: ListingDescriptionValue) {
    super(value);
  }

  static create(raw: { [K in keyof ListingDescriptionValue]: unknown }): IResult<ListingDescription> {
    const { title, city, capacity, nightlyPrice, cleaningFee, cancellationPolicy } = raw;
    if (typeof title !== 'string' || title.length < 1 || title.length > 100 || !title.trim()) {
      return Result.fail(new InvalidTitle(title));
    }
    if (typeof city !== 'string' || !city.trim()) return Result.fail(new InvalidCity(city));
    if (!isWhole(capacity) || capacity < 1 || capacity > 16) return Result.fail(new InvalidCapacity(capacity));
    if (!isWhole(nightlyPrice) || nightlyPrice < 100) return Result.fail(new NightlyPriceTooLow(nightlyPrice));
    if (!isWhole(cleaningFee) || cleaningFee < 0) return Result.fail(new InvalidCleaningFee(cleaningFee));
    if (!CANCELLATION_POLICIES.includes(cancellationPolicy as CancellationPolicy)) {
      return Result.fail(new UnknownCancellationPolicy(cancellationPolicy));
    }
    return Result.ok(
      new ListingDescription({
        title,
        city,
        capacity,
        nightlyPrice,
        cleaningFee,
        cancellationPolicy: cancellationPolicy as CancellationPolicy,
      }),
    );
  }

  protected equalsValue(a: ListingDescriptionValue, b: ListingDescriptionValue): boolean {
    return (Object.keys(a) as (keyof ListingDescriptionValue)[]).every(key => a[key] === b[key]);
  }
}
