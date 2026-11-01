import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { DescriptionFields } from '@Contexts/Listings/Domain/Listing/DTOs';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import {
  CapacityOutOfRange,
  CityBlank,
  CleaningFeeInvalid,
  NightlyPriceTooLow,
  TitleInvalid,
  UnknownCancellationPolicy,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** What a host says about a place: the description a listing replaces, every field checked here. */
export interface Description {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
}

/**
 * A listing's description, valid by construction: the title (1 to 100 characters once trimmed), the
 * city (not blank), the capacity (1 to 16 guests), the nightly price (at least 100 cents), the
 * cleaning fee (0 or more cents) and the cancellation policy. The same checks run on a new
 * description and on a stored one, so a value that could not be written cannot be read either.
 */
export class ListingDescription extends ValueObject<Description> {
  private constructor(value: Description) {
    super(value);
  }

  /** Checks the fields a host sent, or a stored description, and makes the value object if they are allowed. */
  static from(raw: DescriptionFields): IResult<ListingDescription> {
    const title = raw.title.trim();
    if (title.length < 1 || title.length > 100) return Result.fail(new TitleInvalid({ title: raw.title }));

    const city = raw.city.trim();
    if (city.length < 1) return Result.fail(new CityBlank());

    if (!Number.isInteger(raw.capacity) || raw.capacity < 1 || raw.capacity > 16) {
      return Result.fail(new CapacityOutOfRange({ capacity: raw.capacity }));
    }

    if (!Number.isInteger(raw.nightlyPrice) || raw.nightlyPrice < 100) {
      return Result.fail(new NightlyPriceTooLow({ nightlyPrice: raw.nightlyPrice }));
    }

    if (!Number.isInteger(raw.cleaningFee) || raw.cleaningFee < 0) {
      return Result.fail(new CleaningFeeInvalid({ cleaningFee: raw.cleaningFee }));
    }

    const policies: string[] = Object.values(CancellationPolicy);
    if (!policies.includes(raw.cancellationPolicy)) {
      return Result.fail(new UnknownCancellationPolicy({ policy: raw.cancellationPolicy }));
    }

    return Result.ok(
      new ListingDescription({
        title,
        city,
        capacity: raw.capacity,
        nightlyPrice: raw.nightlyPrice,
        cleaningFee: raw.cleaningFee,
        cancellationPolicy: raw.cancellationPolicy as CancellationPolicy,
      }),
    );
  }

  protected equalsValue(a: Description, b: Description): boolean {
    return (
      a.title === b.title &&
      a.city === b.city &&
      a.capacity === b.capacity &&
      a.nightlyPrice === b.nightlyPrice &&
      a.cleaningFee === b.cleaningFee &&
      a.cancellationPolicy === b.cancellationPolicy
    );
  }
}
