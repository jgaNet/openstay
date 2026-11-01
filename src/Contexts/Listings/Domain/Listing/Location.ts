import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { CoordinateNotANumber, CoordinateOutOfRange } from '@Contexts/Listings/Domain/Listing/LocationExceptions';

/** A place on the map, in degrees, as the host sent it: whether it is allowed is the value object's to say. */
export interface LocationFields {
  latitude: number;
  longitude: number;
}

/**
 * Where a listing is on the map, valid by construction: a latitude from -90 to 90 and a longitude from -180 to 180,
 * both finite numbers. A listing has no location until its host places it.
 */
export class Location extends ValueObject<LocationFields> {
  private constructor(value: LocationFields) {
    super(value);
  }

  static from(raw: LocationFields): IResult<Location> {
    if (!Number.isFinite(raw.latitude)) {
      return Result.fail(new CoordinateNotANumber({ coordinate: 'latitude', value: raw.latitude }));
    }
    if (!Number.isFinite(raw.longitude)) {
      return Result.fail(new CoordinateNotANumber({ coordinate: 'longitude', value: raw.longitude }));
    }
    if (raw.latitude < -90 || raw.latitude > 90) {
      return Result.fail(new CoordinateOutOfRange({ coordinate: 'latitude', degrees: raw.latitude }));
    }
    if (raw.longitude < -180 || raw.longitude > 180) {
      return Result.fail(new CoordinateOutOfRange({ coordinate: 'longitude', degrees: raw.longitude }));
    }
    return Result.ok(new Location({ latitude: raw.latitude, longitude: raw.longitude }));
  }

  get latitude(): number {
    return this.value.latitude;
  }

  get longitude(): number {
    return this.value.longitude;
  }

  protected equalsValue(a: LocationFields, b: LocationFields): boolean {
    return a.latitude === b.latitude && a.longitude === b.longitude;
  }
}
