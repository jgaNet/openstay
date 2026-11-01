import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidAmenity, RepeatedAmenity } from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** The amenities a listing may offer, in the order the product lists them. Nothing else is an amenity. */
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

/** What the database holds of a listing's amenities, as the host declared them: in the order the request named them. */
export interface AmenitiesFields {
  amenities: string[];
}

/**
 * The amenities of a listing: each one from `AMENITIES`, and each named once. Declaring them replaces the whole set; a
 * listing has none until its host declares them. The list keeps the order the host gave it; a read shows them in the
 * order of `AMENITIES` (see `inListOrder`).
 */
export class Amenities extends ValueObject<AmenitiesFields> {
  static defaults(): Amenities {
    return new Amenities({ amenities: [] });
  }

  static create(raw: AmenitiesFields): IResult<Amenities> {
    const { amenities } = raw;
    if (!amenities.every(isAmenity)) return Result.fail(new InvalidAmenity());
    if (new Set(amenities).size !== amenities.length) return Result.fail(new RepeatedAmenity());

    return Result.ok(new Amenities({ amenities: [...amenities] }));
  }

  private constructor(fields: AmenitiesFields) {
    super(fields);
  }

  get details(): AmenitiesFields {
    return { amenities: [...this.value.amenities] };
  }

  protected equalsValue(a: AmenitiesFields, b: AmenitiesFields): boolean {
    return a.amenities.length === b.amenities.length && a.amenities.every((amenity, i) => amenity === b.amenities[i]);
  }
}

/** The amenities as the product lists them: the ones given, in the order of `AMENITIES`. */
export function inListOrder(amenities: string[]): string[] {
  return AMENITIES.filter(amenity => amenities.includes(amenity));
}

function isAmenity(value: unknown): value is (typeof AMENITIES)[number] {
  return typeof value === 'string' && (AMENITIES as readonly string[]).includes(value);
}
