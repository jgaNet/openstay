import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { TouristTaxInvalid } from '@Contexts/Listings/Domain/Listing/TouristTaxExceptions';

/** The tourist tax as the request sent it: cents per guest and per night. */
export interface TouristTaxFields {
  perGuestPerNight: number;
}

/**
 * The tourist tax the city asks for, per guest and per night, in cents. It is collected for the city, not for the
 * host, and it is zero until the host declares it. Valid by construction: a whole number of cents, zero or more.
 */
export class TouristTax extends ValueObject<TouristTaxFields> {
  private constructor(value: TouristTaxFields) {
    super(value);
  }

  /** The tax a listing has until its host declares one: nothing. */
  static none(): TouristTax {
    return new TouristTax({ perGuestPerNight: 0 });
  }

  /** Checks the tax a host sent, or a stored one, and makes the value object if it is allowed. */
  static from(raw: TouristTaxFields): IResult<TouristTax> {
    const amount = raw.perGuestPerNight;
    if (!Number.isInteger(amount) || amount < 0) {
      return Result.fail(new TouristTaxInvalid({ perGuestPerNight: amount }));
    }
    return Result.ok(new TouristTax({ perGuestPerNight: amount }));
  }

  get perGuestPerNight(): number {
    return this.value.perGuestPerNight;
  }

  protected equalsValue(a: TouristTaxFields, b: TouristTaxFields): boolean {
    return a.perGuestPerNight === b.perGuestPerNight;
  }
}
