import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidEstablishmentLocation } from './EstablishmentExceptions';

/** A point of the map, in degrees, as it is kept and said: a latitude and a longitude. */
export interface EstablishmentPoint {
  latitude: number;
  longitude: number;
}

/**
 * Where an establishment is on the map, exactly (the establishment-location storm: a hotel's address is public): a latitude from −90 to
 * 90 and a longitude from −180 to 180, in degrees, both finite numbers. Every unit of its room types is placed at the same point. A point
 * out of range is refused by one name, whichever of the two is wrong; a stored point is checked again when it is read.
 */
export class EstablishmentLocation extends ValueObject<EstablishmentPoint> {
  static readonly LATITUDE_MAX = 90;
  static readonly LONGITUDE_MAX = 180;

  static create(raw: { latitude: unknown; longitude: unknown }): IResult<EstablishmentLocation> {
    if (
      !isDegree(raw.latitude, EstablishmentLocation.LATITUDE_MAX) ||
      !isDegree(raw.longitude, EstablishmentLocation.LONGITUDE_MAX)
    ) {
      return Result.fail(new InvalidEstablishmentLocation(raw));
    }
    return Result.ok(new EstablishmentLocation({ latitude: raw.latitude, longitude: raw.longitude }));
  }

  protected equalsValue(a: EstablishmentPoint, b: EstablishmentPoint): boolean {
    return a.latitude === b.latitude && a.longitude === b.longitude;
  }
}

function isDegree(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}
