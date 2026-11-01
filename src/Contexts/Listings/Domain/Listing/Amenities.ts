import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { AmenityRepeated, AmenityUnknown } from '@Contexts/Listings/Domain/Listing/AmenitiesExceptions';

/** The amenities a host may declare, in the order the product lists them. Nothing else is one. */
export const AMENITIES = [
  'wifi',
  'kitchen',
  'parking',
  'washer',
  'air-conditioning',
  'heating',
  'pool',
  'workspace',
] as const;

export type AmenityName = (typeof AMENITIES)[number];

export interface AmenitiesFields {
  names: AmenityName[];
}

/**
 * The amenities of a listing, valid by construction: each is one name of the list, named once. They are kept in the
 * order the host sent them; a screen shows them in the order of the list (see `inCatalogueOrder`). A listing has none
 * until its host declares some.
 */
export class Amenities extends ValueObject<AmenitiesFields> {
  private constructor(value: AmenitiesFields) {
    super(value);
  }

  /** The amenities a listing has until its host declares some: none. */
  static none(): Amenities {
    return new Amenities({ names: [] });
  }

  /** Checks the names a host sent, or stored ones, and makes the value object if each is one name of the list, once. */
  static from(raw: readonly string[]): IResult<Amenities> {
    const names: AmenityName[] = [];
    for (const name of raw) {
      const known = AMENITIES.find(candidate => candidate === name);
      if (known === undefined) return Result.fail(new AmenityUnknown({ amenity: name }));
      if (names.includes(known)) return Result.fail(new AmenityRepeated({ amenity: name }));
      names.push(known);
    }
    return Result.ok(new Amenities({ names }));
  }

  /** The names, in the order they were declared. */
  get names(): AmenityName[] {
    return [...this.value.names];
  }

  protected equalsValue(a: AmenitiesFields, b: AmenitiesFields): boolean {
    return a.names.length === b.names.length && a.names.every((name, index) => name === b.names[index]);
  }
}

/** The names given in the order of the list the product offers, whatever order they were kept in. */
export function inCatalogueOrder(names: readonly string[]): AmenityName[] {
  return AMENITIES.filter(amenity => names.includes(amenity));
}
