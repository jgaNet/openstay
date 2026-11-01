import { Refusal } from '../errors';

/** The amenities a listing may offer, in the order a listing reads them. */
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
 * Checks a set of amenities a host declares: each is one of `AMENITIES`, and none is named twice. Returns the set in the
 * order of `AMENITIES`, so the same set always reads the same way. An empty set is valid: it declares no amenity.
 */
export function checkAmenities(input: readonly string[]): Amenity[] {
  const named = new Set<string>();
  for (const amenity of input) {
    if (!AMENITIES.some(known => known === amenity)) {
      throw new Refusal(422, `the amenities are from ${AMENITIES.join(', ')}, not ${amenity}`);
    }
    if (named.has(amenity)) {
      throw new Refusal(422, `the amenity ${amenity} is named more than once`);
    }
    named.add(amenity);
  }
  return AMENITIES.filter(amenity => named.has(amenity));
}
