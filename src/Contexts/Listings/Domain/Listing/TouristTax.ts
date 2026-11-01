import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidTouristTax } from '@Contexts/Listings/Domain/Listing/ListingExceptions';

export type TouristTaxValue = { touristTax: number };

/**
 * The city's tourist tax, as the host declares it on the listing: per guest and per night, in cents, a
 * whole number of 0 or more; 0 until declared. It is collected for the city, not for the host.
 */
export class TouristTax extends ValueObject<TouristTaxValue> {
  static readonly NONE: TouristTaxValue = { touristTax: 0 };

  static create(perGuestPerNight: unknown): IResult<TouristTax> {
    if (typeof perGuestPerNight !== 'number' || !Number.isInteger(perGuestPerNight) || perGuestPerNight < 0) {
      return Result.fail(new InvalidTouristTax(perGuestPerNight));
    }
    return Result.ok(new TouristTax({ touristTax: perGuestPerNight }));
  }

  protected equalsValue(a: TouristTaxValue, b: TouristTaxValue): boolean {
    return a.touristTax === b.touristTax;
  }
}
