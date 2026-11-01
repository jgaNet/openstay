import { v4 as uuid } from 'uuid';
import { Database } from '../database';
import { nightsOf } from '../dates';
import { badRequest, conflict, notFound } from '../http';
import { TAKEN_NIGHTS, UNBLOCKABLE_NIGHTS } from '../listings/calendar';
import { CancellationPolicy, ownListing } from '../listings/listings';
import { STAY_CONFLICTS } from '../listings/search';
import { QuoteLine } from '../quotes/quotes';

// Booked nights are taken: the calendar, search, quotes and blocking all see them.
TAKEN_NIGHTS.push('SELECT night FROM booked_nights WHERE listing_id = :listing AND night >= :from AND night < :to');
STAY_CONFLICTS.push(
  `EXISTS (SELECT 1 FROM booked_nights bn WHERE bn.listing_id = l.id AND bn.night >= :checkIn AND bn.night < :checkOut)`,
);
UNBLOCKABLE_NIGHTS.push('EXISTS (SELECT 1 FROM booked_nights WHERE listing_id = :listing AND night = :night)');

export type BookingStatus = 'confirmed';

export interface Booking {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: CancellationPolicy;
  status: BookingStatus;
}

/** The longest `Idempotency-Key` taken. */
export const MAX_IDEMPOTENCY_KEY_LENGTH = 200;

/** Checks an `Idempotency-Key` header, refusing one given more than once, empty or too long with 400. */
export function idempotencyKeyOf(header: string | string[] | undefined): string | undefined {
  if (header === undefined) return undefined;
  if (typeof header !== 'string') throw badRequest('Idempotency-Key must be given once');
  if (header.length === 0 || header.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw badRequest(`Idempotency-Key must hold 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`);
  }
  return header;
}

interface QuoteRow {
  id: string;
  traveller_id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  valid_until: string;
}

function bookingWithKey(db: Database, travellerId: string, key: string): string | undefined {
  const row = db
    .prepare('SELECT id FROM bookings WHERE traveller_id = ? AND idempotency_key = ?')
    .get(travellerId, key) as { id: string } | undefined;
  return row?.id;
}

/**
 * Books the stay of the traveller's quote, confirmed at once, keeping what the quote showed. Answers
 * the booking's id and whether it was made now: a key the traveller already booked with makes no new
 * booking and answers that one.
 *
 * Everything is checked and written in one write transaction, which SQLite serializes across every
 * connection to the file, and each night is a row whose key is the listing and the night: however
 * many requests and servers race for a night, one booking holds it.
 */
export function bookQuote(
  db: Database,
  travellerId: string,
  quoteId: string,
  { idempotencyKey, now = new Date() }: { idempotencyKey?: string; now?: Date } = {},
): { id: string; created: boolean } {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = book();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  function book(): { id: string; created: boolean } {
    if (idempotencyKey !== undefined) {
      const earlier = bookingWithKey(db, travellerId, idempotencyKey);
      if (earlier) return { id: earlier, created: false };
    }
    const quote = db.prepare('SELECT * FROM quotes WHERE id = ?').get(quoteId) as QuoteRow | undefined;
    if (!quote || quote.traveller_id !== travellerId) throw notFound('no such quote');
    if (Date.parse(quote.valid_until) <= now.getTime()) throw conflict('the quote is no longer valid');
    const listing = db.prepare('SELECT host_id, status FROM listings WHERE id = ?').get(quote.listing_id) as {
      host_id: string;
      status: string;
    };
    if (listing.status !== 'published') throw conflict('the listing is no longer published');
    for (const query of TAKEN_NIGHTS) {
      const taken = db.prepare(query).get({ listing: quote.listing_id, from: quote.check_in, to: quote.check_out }) as
        { night: string } | undefined;
      if (taken) throw conflict(`the night of ${taken.night} has been taken`);
    }

    const id = uuid();
    db.prepare(
      `INSERT INTO bookings (id, quote_id, traveller_id, listing_id, host_id, check_in, check_out, guests, lines,
         total, cancellation_policy, status, idempotency_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`,
    ).run(
      id,
      quote.id,
      travellerId,
      quote.listing_id,
      listing.host_id,
      quote.check_in,
      quote.check_out,
      quote.guests,
      quote.lines,
      quote.total,
      quote.cancellation_policy,
      idempotencyKey ?? null,
      now.toISOString(),
    );
    const night = db.prepare('INSERT INTO booked_nights (listing_id, night, booking_id) VALUES (?, ?, ?)');
    for (const date of nightsOf(quote.check_in, quote.check_out)) night.run(quote.listing_id, date, id);
    return { id, created: true };
  }
}

interface BookingRow {
  id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  status: BookingStatus;
}

const BOOKING_COLUMNS =
  'id, listing_id, traveller_id, host_id, check_in, check_out, guests, lines, total, cancellation_policy, status';

const toBooking = (row: BookingRow): Booking => ({
  id: row.id,
  listingId: row.listing_id,
  travellerId: row.traveller_id,
  hostId: row.host_id,
  checkIn: row.check_in,
  checkOut: row.check_out,
  guests: row.guests,
  lines: JSON.parse(row.lines) as QuoteLine[],
  total: row.total,
  cancellationPolicy: row.cancellation_policy,
  status: row.status,
});

/** The booking, for its traveller and the listing's host; to anyone else it does not exist (404). */
export function findBooking(db: Database, id: string, accountId: string): Booking {
  const row = db.prepare(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE id = ?`).get(id) as BookingRow | undefined;
  if (!row || (row.traveller_id !== accountId && row.host_id !== accountId)) throw notFound();
  return toBooking(row);
}

/** The traveller's bookings, the most recently made first. */
export function bookingsOf(db: Database, travellerId: string): Booking[] {
  const rows = db
    .prepare(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE traveller_id = ? ORDER BY seq DESC`)
    .all(travellerId) as unknown as BookingRow[];
  return rows.map(toBooking);
}

/** The listing's bookings, for its host, the most recently made first. */
export function bookingsOfListing(db: Database, listingId: string, accountId: string): Booking[] {
  ownListing(db, listingId, accountId);
  const rows = db
    .prepare(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE listing_id = ? ORDER BY seq DESC`)
    .all(listingId) as unknown as BookingRow[];
  return rows.map(toBooking);
}
