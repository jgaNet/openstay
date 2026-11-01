import { cityKey, Database } from '../database';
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

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a `YYYY-MM-DD` that names a day of the calendar. */
function isDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** One query parameter, at most once, or a 400. */
function parameter(query: Record<string, unknown>, name: string): string | undefined {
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
 * true when the listing cannot give some night of the stay. Blocked nights and bookings add theirs.
 */
export const STAY_CONFLICTS: string[] = [];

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
