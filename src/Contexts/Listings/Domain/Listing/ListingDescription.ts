import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  InvalidCancellationPolicy,
  InvalidCapacity,
  InvalidCity,
  InvalidCleaningFee,
  InvalidNightlyPrice,
  InvalidTitle,
} from './ListingExceptions';

/** How a booking is refunded when its guest cancels. What each one means is written with cancellations. */
export enum CancellationPolicy {
  FLEXIBLE = 'flexible',
  MODERATE = 'moderate',
  STRICT = 'strict',
}

/** What a host says about a place: every field a listing has, as the host gave it. Money is in cents. */
export interface ListingDetails {
  title: string;
  city: string;
  capacity: number;
  /** The price of a night in cents; `null` while the listing has none, as a free listing has none (the free-hosting storm). */
  nightlyPrice: number | null;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
}

/**
 * The description of a listing, validated as a whole: each field's rule is the value object's, so a
 * description that exists is one a listing may hold. Its values are the ones the host sent, trimmed
 * where a blank is a refusal.
 */
export class ListingDescription extends ValueObject<ListingDetails> {
  static readonly TITLE_MAX_LENGTH = 100;
  static readonly CAPACITY_MIN = 1;
  static readonly CAPACITY_MAX = 16;
  static readonly NIGHTLY_PRICE_MIN = 100;
  static readonly CLEANING_FEE_MIN = 0;

  static create(
    raw: { [K in Exclude<keyof ListingDetails, 'nightlyPrice'>]: unknown } & { nightlyPrice?: unknown },
  ): IResult<ListingDescription> {
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    if (!title || [...title].length > ListingDescription.TITLE_MAX_LENGTH)
      return Result.fail(new InvalidTitle(raw.title));

    const city = typeof raw.city === 'string' ? raw.city.trim() : '';
    if (!city) return Result.fail(new InvalidCity(raw.city));

    const { CAPACITY_MIN, CAPACITY_MAX, NIGHTLY_PRICE_MIN, CLEANING_FEE_MIN } = ListingDescription;
    if (
      !Number.isInteger(raw.capacity) ||
      (raw.capacity as number) < CAPACITY_MIN ||
      (raw.capacity as number) > CAPACITY_MAX
    ) {
      return Result.fail(new InvalidCapacity(raw.capacity));
    }
    // No price is no price yet: a paid listing needs one only to be published (the free-hosting storm).
    const nightlyPrice = raw.nightlyPrice === undefined || raw.nightlyPrice === null ? null : raw.nightlyPrice;
    if (nightlyPrice !== null && (!Number.isInteger(nightlyPrice) || (nightlyPrice as number) < NIGHTLY_PRICE_MIN)) {
      return Result.fail(new InvalidNightlyPrice(raw.nightlyPrice));
    }
    if (!Number.isInteger(raw.cleaningFee) || (raw.cleaningFee as number) < CLEANING_FEE_MIN) {
      return Result.fail(new InvalidCleaningFee(raw.cleaningFee));
    }
    const policy = Object.values(CancellationPolicy).find(each => each === raw.cancellationPolicy);
    if (!policy) return Result.fail(new InvalidCancellationPolicy(raw.cancellationPolicy));

    return Result.ok(
      new ListingDescription({
        title,
        city,
        capacity: raw.capacity as number,
        nightlyPrice: nightlyPrice as number | null,
        cleaningFee: raw.cleaningFee as number,
        cancellationPolicy: policy,
      }),
    );
  }

  /** The same description with another title, as the host wrote it: every other field stays as it is. */
  withTitle(title: string): IResult<ListingDescription> {
    return ListingDescription.create({ ...this.value, title });
  }

  protected equalsValue(a: ListingDetails, b: ListingDetails): boolean {
    return (
      a.title === b.title &&
      a.city === b.city &&
      a.capacity === b.capacity &&
      a.nightlyPrice === b.nightlyPrice &&
      a.cleaningFee === b.cleaningFee &&
      a.cancellationPolicy === b.cancellationPolicy
    );
  }

  private constructor(details: ListingDetails) {
    super(details);
  }
}
