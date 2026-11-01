import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidLatitude, InvalidLongitude } from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** Where a listing is, in degrees, as its host placed it. */
export interface LocationFields {
  latitude: number;
  longitude: number;
}

/**
 * Where a place is on the map: a latitude from −90 to 90 and a longitude from −180 to 180, both finite numbers in
 * degrees. A listing has no location until its host places it.
 */
export class Location extends ValueObject<LocationFields> {
  static create(raw: LocationFields): IResult<Location> {
    if (!isInRange(raw.latitude, 90)) return Result.fail(new InvalidLatitude());
    if (!isInRange(raw.longitude, 180)) return Result.fail(new InvalidLongitude());

    return Result.ok(new Location({ latitude: raw.latitude, longitude: raw.longitude }));
  }

  private constructor(fields: LocationFields) {
    super(fields);
  }

  get details(): LocationFields {
    return this.value;
  }

  protected equalsValue(a: LocationFields, b: LocationFields): boolean {
    return a.latitude === b.latitude && a.longitude === b.longitude;
  }
}

function isInRange(value: number, limit: number): boolean {
  return Number.isFinite(value) && value >= -limit && value <= limit;
}
