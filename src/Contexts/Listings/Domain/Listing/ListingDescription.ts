import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { CancellationPolicy, isCancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import {
  BlankCity,
  InvalidCapacity,
  InvalidCleaningFee,
  InvalidNightlyPrice,
  InvalidTitle,
  UnknownCancellationPolicy,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** What a host gives a place, as it arrived: money in whole cents, the policy as its name. */
export interface ListingFields {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
}

/** The description of a place once every field has been checked. */
export interface ListingDetails {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
}

/**
 * What a place is and what it costs: the fields a host replaces as a whole. Every rule is checked here, once,
 * and the value is kept as it was checked (the title and the city without their surrounding spaces).
 */
export class ListingDescription extends ValueObject<ListingDetails> {
  static readonly TITLE_MAX_LENGTH = 100;
  static readonly CAPACITY_MIN = 1;
  static readonly CAPACITY_MAX = 16;
  static readonly NIGHTLY_PRICE_MIN = 100;

  static create(raw: ListingFields): IResult<ListingDescription> {
    const title = raw.title.trim();
    if (title.length === 0 || title.length > ListingDescription.TITLE_MAX_LENGTH) {
      return Result.fail(new InvalidTitle());
    }

    const city = raw.city.trim();
    if (city.length === 0) return Result.fail(new BlankCity());

    const { capacity, nightlyPrice, cleaningFee } = raw;
    if (
      !isWhole(capacity) ||
      capacity < ListingDescription.CAPACITY_MIN ||
      capacity > ListingDescription.CAPACITY_MAX
    ) {
      return Result.fail(new InvalidCapacity());
    }
    if (!isWhole(nightlyPrice) || nightlyPrice < ListingDescription.NIGHTLY_PRICE_MIN) {
      return Result.fail(new InvalidNightlyPrice());
    }
    if (!isWhole(cleaningFee) || cleaningFee < 0) return Result.fail(new InvalidCleaningFee());

    const policy = raw.cancellationPolicy;
    if (!isCancellationPolicy(policy)) return Result.fail(new UnknownCancellationPolicy({ policy }));

    return Result.ok(
      new ListingDescription({ title, city, capacity, nightlyPrice, cleaningFee, cancellationPolicy: policy }),
    );
  }

  private constructor(details: ListingDetails) {
    super(details);
  }

  get details(): ListingDetails {
    return this.value;
  }

  protected equalsValue(a: ListingDetails, b: ListingDetails): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
  }
}

function isWhole(value: number): boolean {
  return Number.isInteger(value);
}
