/**
 * The amenities a place may offer, as a vocabulary every context agrees on: Listings keeps what a host declares
 * from this list, and Booking refuses a search that names an amenity outside it (ADR 15). The list is this one,
 * and no other; a read shows them in this order.
 */
export const AMENITIES = [
  'wifi',
  'kitchen',
  'parking',
  'washer',
  'air-conditioning',
  'heating',
  'pool',
  'garden',
  'workspace',
] as const;

export type AmenityName = (typeof AMENITIES)[number];
