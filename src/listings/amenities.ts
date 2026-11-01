import { requireObject } from '../fields';
import { HttpError } from '../http';

/** The amenities a listing may offer, in the order the product lists them. Nothing else may be declared. */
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
export type Amenity = (typeof AMENITIES)[number];

/**
 * The amenities a host declares: `amenities` in the body, a list of strings. A missing field, a field that is not a list
 * or a list with a non-string is `400`. An amenity outside `AMENITIES`, or one named twice, is `422`.
 * Answers them in the order of `AMENITIES`, so the set is the same however the host listed it.
 */
export function parseAmenities(body: unknown): Amenity[] {
  const fields = requireObject(body);
  const value = fields.amenities;
  if (value === undefined) {
    throw new HttpError(400, 'amenities is required');
  }
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'amenities must be a list');
  }
  const named = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new HttpError(400, 'amenities must be a list of strings');
    }
    if (!(AMENITIES as readonly string[]).includes(item)) {
      throw new HttpError(422, `amenities must be among ${AMENITIES.join(', ')}; ${item} is not`);
    }
    if (named.has(item)) {
      throw new HttpError(422, `amenity ${item} is named twice`);
    }
    named.add(item);
  }
  return AMENITIES.filter(amenity => named.has(amenity));
}
