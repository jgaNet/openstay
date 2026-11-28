import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidLatitude, InvalidLongitude } from './ListingExceptions';

export interface LocationDetails {
  latitude: number;
  longitude: number;
}

/**
 * Where a listing is, in degrees: a latitude from −90 to 90 and a longitude from −180 to 180, both finite numbers.
 * A listing has no location until its host places it; the value is validated as a whole when it is made.
 */
export class Location extends ValueObject<LocationDetails> {
  static readonly LATITUDE_MAX = 90;
  static readonly LONGITUDE_MAX = 180;

  static create(raw: { latitude: unknown; longitude: unknown }): IResult<Location> {
    if (!isDegree(raw.latitude, Location.LATITUDE_MAX)) return Result.fail(new InvalidLatitude(raw.latitude));
    if (!isDegree(raw.longitude, Location.LONGITUDE_MAX)) return Result.fail(new InvalidLongitude(raw.longitude));
    return Result.ok(new Location({ latitude: raw.latitude, longitude: raw.longitude }));
  }

  protected equalsValue(a: LocationDetails, b: LocationDetails): boolean {
    return a.latitude === b.latitude && a.longitude === b.longitude;
  }
}

function isDegree(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}
