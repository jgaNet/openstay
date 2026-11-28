import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { AMENITIES, AmenityName } from '@SharedKernel/Domain/Amenities';

import { InvalidAmenities, RepeatedAmenity, UnknownAmenity } from './ListingExceptions';

export interface AmenitiesDetails {
  names: AmenityName[];
}

/**
 * What a place offers: a set of amenities from the fixed list, kept in the order the host gave them. It is validated as a
 * whole: every name is on the list, and none is named twice. Until the host declares them it is empty.
 */
export class Amenities extends ValueObject<AmenitiesDetails> {
  static create(raw: unknown): IResult<Amenities> {
    if (!Array.isArray(raw)) return Result.fail(new InvalidAmenities(raw));

    const names: AmenityName[] = [];
    for (const each of raw) {
      if (!(AMENITIES as readonly unknown[]).includes(each)) return Result.fail(new UnknownAmenity(each));
      if (names.includes(each as AmenityName)) return Result.fail(new RepeatedAmenity(each));
      names.push(each as AmenityName);
    }
    return Result.ok(new Amenities({ names }));
  }

  /** The amenities a listing has until its host declares them: none. */
  static unset(): Amenities {
    return new Amenities({ names: [] });
  }

  get names(): AmenityName[] {
    return [...this.value.names];
  }

  protected equalsValue(a: AmenitiesDetails, b: AmenitiesDetails): boolean {
    return a.names.length === b.names.length && a.names.every((name, i) => name === b.names[i]);
  }
}
