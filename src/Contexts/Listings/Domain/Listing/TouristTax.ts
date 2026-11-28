import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidTouristTax } from './ListingExceptions';

export interface TouristTaxDetails {
  /** The tax per guest and per night, in cents: 0 or more. */
  perGuestPerNight: number;
}

/**
 * The city's tourist tax a listing carries, per guest and per night, in whole cents, 0 or more. It is collected for
 * the city, not for the host, and it is 0 until the host declares it.
 */
export class TouristTax extends ValueObject<TouristTaxDetails> {
  static create(raw: unknown): IResult<TouristTax> {
    if (!Number.isInteger(raw) || (raw as number) < 0) return Result.fail(new InvalidTouristTax(raw));
    return Result.ok(new TouristTax({ perGuestPerNight: raw as number }));
  }

  /** The tax a listing has until its host declares one. */
  static unset(): TouristTax {
    return new TouristTax({ perGuestPerNight: 0 });
  }

  protected equalsValue(a: TouristTaxDetails, b: TouristTaxDetails): boolean {
    return a.perGuestPerNight === b.perGuestPerNight;
  }
}
