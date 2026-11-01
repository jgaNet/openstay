import type { Problem } from '../listings/listing-description';

/** The most listings one bulk request may change. */
export const MAX_BULK_LISTINGS = 50;

/**
 * Reads the listings of a bulk request: `listingIds`, a list of listing ids, each named once. A value that is not a list
 * of strings is a 400; a list with no listing, more than `MAX_BULK_LISTINGS`, or one that names a listing twice is a 422.
 */
export function describeListingIds(value: unknown): string[] | Problem {
  if (!Array.isArray(value) || !value.every(id => typeof id === 'string')) {
    return { status: 400, error: 'listingIds must be a list of listing ids' };
  }
  if (value.length < 1 || value.length > MAX_BULK_LISTINGS) {
    return { status: 422, error: `listingIds must name from 1 to ${MAX_BULK_LISTINGS} listings` };
  }
  if (new Set(value).size !== value.length) {
    return { status: 422, error: 'listingIds must not name a listing twice' };
  }
  return value as string[];
}
