import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidLatitude, InvalidLongitude, InvalidPostalCode } from './ListingExceptions';

export interface LocationDetails {
  latitude: number;
  longitude: number;
  /**
   * The postal code of the address the listing was placed at, as its host wrote it or the geocoder found it, `null` when none was
   * given: a search by region reads it (a French postal code starts with its département).
   */
  postalCode: string | null;
}

/** A postal code: 2 to 10 letters, digits, spaces or hyphens, at least one digit, read in capitals (`29200`, `SW1A 1AA`). */
const POSTAL_CODE = /^(?=.*\d)[A-Z0-9][A-Z0-9 -]{1,9}$/;

/**
 * Where a listing is, in degrees: a latitude from −90 to 90 and a longitude from −180 to 180, both finite numbers, and the postal
 * code of its address when one is given. A listing has no location until its host places it; the value is validated as a whole when
 * it is made.
 */
export class Location extends ValueObject<LocationDetails> {
  static readonly LATITUDE_MAX = 90;
  static readonly LONGITUDE_MAX = 180;

  static create(raw: { latitude: unknown; longitude: unknown; postalCode?: unknown }): IResult<Location> {
    if (!isDegree(raw.latitude, Location.LATITUDE_MAX)) return Result.fail(new InvalidLatitude(raw.latitude));
    if (!isDegree(raw.longitude, Location.LONGITUDE_MAX)) return Result.fail(new InvalidLongitude(raw.longitude));
    let postalCode: string | null = null;
    if (raw.postalCode !== undefined && raw.postalCode !== null) {
      const code = typeof raw.postalCode === 'string' ? raw.postalCode.trim().toUpperCase().replace(/\s+/g, ' ') : '';
      if (!POSTAL_CODE.test(code)) return Result.fail(new InvalidPostalCode(raw.postalCode));
      postalCode = code;
    }
    return Result.ok(new Location({ latitude: raw.latitude, longitude: raw.longitude, postalCode }));
  }

  protected equalsValue(a: LocationDetails, b: LocationDetails): boolean {
    return a.latitude === b.latitude && a.longitude === b.longitude && a.postalCode === b.postalCode;
  }
}

function isDegree(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}
