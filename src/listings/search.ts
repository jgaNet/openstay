import { cityKey, Database } from '../database';
import { isDate } from '../dates';
import { badRequest } from '../http';
import { Listing, ListingRow, LISTING_COLUMNS, toListing } from './listings';

/** The nights from `checkIn` to the night before `checkOut`, as `YYYY-MM-DD` dates; at least one night. */
export interface Stay {
  checkIn: string;
  checkOut: string;
}

export interface Search {
  city: string;
  stay?: Stay;
  guests: number;
}

/** One query parameter, at most once, or a 400. */
export function parameter(query: Record<string, unknown>, name: string): string | undefined {
  const value = query[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw badRequest(`${name} must be given once`);
  return value;
}

/** Reads a search from the query string, refusing one that makes no sense with a 400. */
export function searchOf(query: Record<string, unknown>): Search {
  const city = parameter(query, 'city');
  if (city === undefined || city.trim() === '') throw badRequest('city is required');

  const checkIn = parameter(query, 'checkIn');
  const checkOut = parameter(query, 'checkOut');
  let stay: Stay | undefined;
  if (checkIn !== undefined || checkOut !== undefined) {
    if (checkIn === undefined || checkOut === undefined) {
      throw badRequest('checkIn and checkOut are given both or neither');
    }
    if (!isDate(checkIn)) throw badRequest('checkIn must be a date, YYYY-MM-DD');
    if (!isDate(checkOut)) throw badRequest('checkOut must be a date, YYYY-MM-DD');
    if (checkOut <= checkIn) throw badRequest('checkOut must be after checkIn');
    stay = { checkIn, checkOut };
  }

  const guestsText = parameter(query, 'guests');
  let guests = 1;
  if (guestsText !== undefined) {
    if (!/^\d+$/.test(guestsText)) throw badRequest('guests must be a whole number, at least 1');
    guests = Number(guestsText);
    if (guests < 1) throw badRequest('guests must be a whole number, at least 1');
  }

  return { city, stay, guests };
}

/**
 * Conditions, in SQL over the `listings` row `l` and the parameters `:checkIn` and `:checkOut`, each
 * true when the listing cannot take the stay. Bookings add theirs.
 */
export const STAY_CONFLICTS: string[] = [
  // a night of the stay is blocked
  `EXISTS (SELECT 1 FROM blocked_nights b WHERE b.listing_id = l.id AND b.night >= :checkIn AND b.night < :checkOut)`,
  // the stay is shorter or longer than the listing takes
  `CAST(julianday(:checkOut) - julianday(:checkIn) AS INTEGER) NOT BETWEEN l.min_nights AND l.max_nights`,
];

/**
 * Published listings in the city that take that many guests and can give every night of the stay, in
 * the stated order: the lowest nightly price, then the first published, then by id.
 */
export function searchListings(db: Database, search: Search): Listing[] {
  const conflicts = search.stay ? STAY_CONFLICTS.map(condition => ` AND NOT (${condition})`).join('') : '';
  const rows = db
    .prepare(
      `SELECT ${LISTING_COLUMNS} FROM listings l
       WHERE l.city_key = :city AND l.status = 'published' AND l.capacity >= :guests${conflicts}
       ORDER BY l.nightly_price, l.published_seq, l.id`,
    )
    .all({
      city: cityKey(search.city),
      guests: search.guests,
      ...(search.stay && conflicts ? { checkIn: search.stay.checkIn, checkOut: search.stay.checkOut } : {}),
    }) as unknown as ListingRow[];
  return rows.map(toListing);
}
