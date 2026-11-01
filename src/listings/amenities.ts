import { isRecord, Problem } from './listing-description';

/** The amenities a listing may offer. Nothing else is one. Listed in the order they are shown. */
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

export function isAmenity(value: string): value is Amenity {
  return (AMENITIES as readonly string[]).includes(value);
}

/**
 * Reads the amenities from a request body: a list of amenity names, which replaces the whole set. A body or list of the
 * wrong JSON type is a 400; a name that is not an amenity, or one named twice, is a 422. The result is in the order of
 * `AMENITIES`, whatever the order sent.
 */
export function describeAmenities(body: unknown): Amenity[] | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { amenities } = body;
  if (!Array.isArray(amenities) || !amenities.every((name): name is string => typeof name === 'string')) {
    return { status: 400, error: 'amenities must be a list of strings' };
  }
  if (!amenities.every(isAmenity)) {
    return { status: 422, error: `the amenities must be from: ${AMENITIES.join(', ')}` };
  }
  if (new Set(amenities).size !== amenities.length) {
    return { status: 422, error: 'an amenity cannot be named twice' };
  }
  return AMENITIES.filter(amenity => amenities.includes(amenity));
}
