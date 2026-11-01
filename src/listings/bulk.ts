import { requireObject } from '../fields';
import { HttpError } from '../http';

/** The most listings one bulk change names. */
export const MAX_LISTINGS_PER_CHANGE = 50;

/**
 * The listings a bulk change names: `listingIds` in the body, a list of ids, each named once. A missing field, or a list
 * that is not a list of strings, is `400`; an empty list, one longer than `MAX_LISTINGS_PER_CHANGE`, or one that names a
 * listing twice is `422`.
 */
export function parseListingIds(body: unknown): string[] {
  const value = requireObject(body).listingIds;
  if (value === undefined) {
    throw new HttpError(400, 'listingIds is required');
  }
  if (!Array.isArray(value) || value.some(id => typeof id !== 'string')) {
    throw new HttpError(400, 'listingIds must be a list of listing ids');
  }
  const ids = value as string[];
  if (ids.length === 0) {
    throw new HttpError(422, 'listingIds must name at least one listing');
  }
  if (ids.length > MAX_LISTINGS_PER_CHANGE) {
    throw new HttpError(422, `listingIds must name at most ${MAX_LISTINGS_PER_CHANGE} listings`);
  }
  if (new Set(ids).size !== ids.length) {
    throw new HttpError(422, 'listingIds must not name a listing twice');
  }
  return ids;
}
