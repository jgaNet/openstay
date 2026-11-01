import { Database } from '../database';
import { isDate, nightsBetween, nightsOf } from '../dates';
import { badRequest, conflict, unprocessable } from '../http';
import { BOOKING_MODES, findListing, ownListing } from './listings';

/** The nights from `from` to the night before `to`, as `YYYY-MM-DD` dates. */
export interface NightRange {
  from: string;
  to: string;
}

/** The most nights a range, and a stay limit, may hold. */
export const MAX_NIGHTS = 365;

/** Checks the dates of a range, refusing one that is not a pair of dates with 400. */
export function rangeOf(from: string, to: string): NightRange {
  if (!isDate(from)) throw badRequest('from must be a date, YYYY-MM-DD');
  if (!isDate(to)) throw badRequest('to must be a date, YYYY-MM-DD');
  return { from, to };
}

/** Refuses with `refuse` a range that has no night, or more than `MAX_NIGHTS`. */
function checkLength(range: NightRange, refuse: (message: string) => Error): void {
  const nights = nightsBetween(range.from, range.to);
  if (nights < 1) throw refuse('to must be after from');
  if (nights > MAX_NIGHTS) throw refuse(`a range holds at most ${MAX_NIGHTS} nights`);
}

/** The listing, if the account is its host and it may still change. */
function changeableListing(db: Database, id: string, accountId: string) {
  const listing = ownListing(db, id, accountId);
  if (listing.status === 'archived') throw conflict('an archived listing changes no more');
  return listing;
}

/**
 * Conditions, in SQL over the parameters `:listing` and `:night`, each true when a night is taken in a
 * way the host cannot block over. Bookings add theirs.
 */
export const UNBLOCKABLE_NIGHTS: string[] = [];

export function blockNights(db: Database, id: string, accountId: string, range: NightRange): void {
  changeableListing(db, id, accountId);
  checkLength(range, unprocessable);
  const nights = nightsOf(range.from, range.to);
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const condition of UNBLOCKABLE_NIGHTS) {
      const taken = db.prepare(`SELECT 1 WHERE ${condition}`);
      for (const night of nights) {
        if (taken.get({ listing: id, night })) throw conflict(`the night of ${night} cannot be blocked`);
      }
    }
    const insert = db.prepare('INSERT OR IGNORE INTO blocked_nights (listing_id, night) VALUES (?, ?)');
    for (const night of nights) insert.run(id, night);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function unblockNights(db: Database, id: string, accountId: string, range: NightRange): void {
  changeableListing(db, id, accountId);
  checkLength(range, unprocessable);
  db.prepare('DELETE FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?').run(
    id,
    range.from,
    range.to,
  );
}

export function setStayLimits(db: Database, id: string, accountId: string, minNights: number, maxNights: number) {
  changeableListing(db, id, accountId);
  if (!Number.isInteger(minNights) || minNights < 1)
    throw unprocessable('minNights must be a whole number, at least 1');
  if (!Number.isInteger(maxNights) || maxNights > MAX_NIGHTS) {
    throw unprocessable(`maxNights must be a whole number, at most ${MAX_NIGHTS}`);
  }
  if (minNights > maxNights) throw unprocessable('minNights must not be above maxNights');
  db.prepare('UPDATE listings SET min_nights = ?, max_nights = ? WHERE id = ?').run(minNights, maxNights, id);
}

/** Declares the city's tourist tax, per guest and per night, in cents. */
export function setTouristTax(db: Database, id: string, accountId: string, perGuestPerNight: number): void {
  changeableListing(db, id, accountId);
  if (!Number.isSafeInteger(perGuestPerNight) || perGuestPerNight < 0) {
    throw unprocessable('perGuestPerNight must be a whole number of cents, 0 or more');
  }
  db.prepare('UPDATE listings SET tourist_tax = ? WHERE id = ?').run(perGuestPerNight, id);
}

/** Sets whether bookings of the listing are confirmed at once or wait for the host; requests made stay requests. */
export function setBookingMode(db: Database, id: string, accountId: string, mode: string): void {
  changeableListing(db, id, accountId);
  if (!(BOOKING_MODES as readonly string[]).includes(mode)) {
    throw unprocessable(`mode must be one of ${BOOKING_MODES.join(', ')}`);
  }
  db.prepare('UPDATE listings SET booking_mode = ? WHERE id = ?').run(mode, id);
}

export interface CalendarNight {
  date: string;
  available: boolean;
}

/**
 * Queries, in SQL over the parameters `:listing`, `:from` and `:to`, each answering the `night`s of
 * the range that cannot be booked. Bookings add theirs.
 */
export const TAKEN_NIGHTS: string[] = [
  'SELECT night FROM blocked_nights WHERE listing_id = :listing AND night >= :from AND night < :to',
];

/** Whether each night of the range can be booked, for anyone who can see the listing. */
export function calendarOf(db: Database, id: string, viewerId: string | undefined, range: NightRange): CalendarNight[] {
  findListing(db, id, viewerId);
  checkLength(range, badRequest);
  const taken = new Set<string>();
  for (const query of TAKEN_NIGHTS) {
    const rows = db.prepare(query).all({ listing: id, from: range.from, to: range.to }) as { night: string }[];
    for (const row of rows) taken.add(row.night);
  }
  return nightsOf(range.from, range.to).map(date => ({ date, available: !taken.has(date) }));
}
