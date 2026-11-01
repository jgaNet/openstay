/**
 * The amenities a place may offer, in the order the product lists them. Nothing else is one. Listings declares
 * them and Booking's search filters by them, so the list is the vocabulary both contexts agree on (docs/adr/0013-search-filters-narrow-the-listings-at-the-port.md).
 */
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

/** Whether a name is one of the amenities the application offers, spelt exactly so. */
export function isAmenityName(name: string): name is AmenityName {
  return (AMENITIES as readonly string[]).includes(name);
}
