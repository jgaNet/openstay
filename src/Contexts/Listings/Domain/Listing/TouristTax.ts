import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidTouristTax } from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** The city's tourist tax a listing declares, as it arrived: cents per guest and per night. */
export interface TouristTaxFields {
  perGuestPerNight: number;
}

/**
 * The tourist tax of a listing: a whole number of cents per guest and per night, 0 or more. It is collected for the
 * city, not for the host, and is 0 until the host declares it. A quote names it as a line of its own (ADR 6).
 */
export class TouristTax extends ValueObject<TouristTaxFields> {
  static defaults(): TouristTax {
    return new TouristTax({ perGuestPerNight: 0 });
  }

  static create(raw: TouristTaxFields): IResult<TouristTax> {
    const { perGuestPerNight } = raw;
    if (!Number.isSafeInteger(perGuestPerNight) || perGuestPerNight < 0) {
      return Result.fail(new InvalidTouristTax());
    }
    return Result.ok(new TouristTax({ perGuestPerNight }));
  }

  private constructor(fields: TouristTaxFields) {
    super(fields);
  }

  get details(): TouristTaxFields {
    return this.value;
  }

  protected equalsValue(a: TouristTaxFields, b: TouristTaxFields): boolean {
    return a.perGuestPerNight === b.perGuestPerNight;
  }
}
