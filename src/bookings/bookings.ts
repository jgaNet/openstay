import { v4 as uuid } from 'uuid';
import { Database, SQL_NOW } from '../database';
import { nightsOf } from '../dates';
import { badRequest, conflict, forbidden, notFound } from '../http';
import { TAKEN_NIGHTS, UNBLOCKABLE_NIGHTS } from '../listings/calendar';
import { BookingMode, CancellationPolicy, ownListing } from '../listings/listings';
import { STAY_CONFLICTS } from '../listings/search';
import { recordNotice } from '../notifications/notices';
import { QuoteLine } from '../quotes/quotes';
import { Canceller, refundableAmount } from './refunds';

/**
 * A night of `booked_nights` holds while its booking is confirmed (`held_until` is NULL) or its request
 * is waiting; once the request's time has passed, it holds no more, without anyone acting on it.
 */
const HOLDS = (alias: string) => `(${alias}.held_until IS NULL OR ${alias}.held_until > ${SQL_NOW})`;

// Booked and requested nights are taken: the calendar, search, quotes and blocking all see them.
TAKEN_NIGHTS.push(
  `SELECT night FROM booked_nights bn WHERE bn.listing_id = :listing AND bn.night >= :from AND bn.night < :to
     AND ${HOLDS('bn')}`,
);
STAY_CONFLICTS.push(
  `EXISTS (SELECT 1 FROM booked_nights bn WHERE bn.listing_id = l.id AND bn.night >= :checkIn AND bn.night < :checkOut
     AND ${HOLDS('bn')})`,
);
UNBLOCKABLE_NIGHTS.push(
  `EXISTS (SELECT 1 FROM booked_nights bn WHERE bn.listing_id = :listing AND bn.night = :night AND ${HOLDS('bn')})`,
);

/**
 * `requested` waits for the host, who makes it `confirmed` or `declined`, or it becomes `expired`;
 * a `confirmed` booking may become `cancelled`.
 */
export type BookingStatus = 'confirmed' | 'requested' | 'declined' | 'expired' | 'cancelled';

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
  /** While a request waits: when it expires. */
  expiresAt?: string;
  /** Once cancelled: who cancelled it, when, and what is refundable. */
  cancellation?: { by: Canceller; at: string; refundable: number };
  /** Once cancelled: what is owed back. Nothing is paid through OpenStay yet, so it is only ever owed. */
  refund?: { amount: number; status: 'owed' };
  /** Once confirmed (and still once cancelled): the other party's email, for the one reading it. */
  contact?: { email: string } | null;
}

/** One change of a booking's state: to what, by which account (or nobody), and when. */
export interface BookingEvent {
  status: BookingStatus;
  by: string | null;
  at: string;
}

function recordEvent(db: Database, bookingId: string, status: BookingStatus, by: string | null, at: Date) {
  db.prepare('INSERT INTO booking_events (booking_id, status, by_account_id, at) VALUES (?, ?, ?, ?)').run(
    bookingId,
    status,
    by,
    at.toISOString(),
  );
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
 * Books the stay of the traveller's quote, keeping what the quote showed: confirmed at once if the
 * listing books instantly, else requested, holding its nights for `requestTtlSeconds`. Answers
 * the booking's id and whether it was made now: a key the traveller already booked with makes no new
 * booking and answers that one. With `notify`, a new booking is recorded with its notice to the host.
 *
 * Everything is checked and written in one write transaction, which SQLite serializes across every
 * connection to the file, and each night is a row whose key is the listing and the night: however
 * many requests and servers race for a night, one booking holds it.
 */
export function bookQuote(
  db: Database,
  travellerId: string,
  quoteId: string,
  {
    idempotencyKey,
    requestTtlSeconds,
    now = new Date(),
    notify = false,
  }: { idempotencyKey?: string; requestTtlSeconds: number; now?: Date; notify?: boolean },
): { id: string; created: boolean } {
  return inTransaction(db, book);

  function book(): { id: string; created: boolean } {
    if (idempotencyKey !== undefined) {
      const earlier = bookingWithKey(db, travellerId, idempotencyKey);
      if (earlier) return { id: earlier, created: false };
    }
    const quote = db.prepare('SELECT * FROM quotes WHERE id = ?').get(quoteId) as QuoteRow | undefined;
    if (!quote || quote.traveller_id !== travellerId) throw notFound('no such quote');
    if (Date.parse(quote.valid_until) <= now.getTime()) throw conflict('the quote is no longer valid');
    const listing = db
      .prepare('SELECT host_id, status, booking_mode FROM listings WHERE id = ?')
      .get(quote.listing_id) as { host_id: string; status: string; booking_mode: BookingMode };
    if (listing.status !== 'published') throw conflict('the listing is no longer published');
    for (const query of TAKEN_NIGHTS) {
      const taken = db.prepare(query).get({ listing: quote.listing_id, from: quote.check_in, to: quote.check_out }) as
        { night: string } | undefined;
      if (taken) throw conflict(`the night of ${taken.night} has been taken`);
    }
    // Nights of requests that have expired hold no more: their rows make way for this booking.
    db.prepare(
      `DELETE FROM booked_nights
       WHERE listing_id = ? AND night >= ? AND night < ? AND held_until IS NOT NULL AND held_until <= ${SQL_NOW}`,
    ).run(quote.listing_id, quote.check_in, quote.check_out);

    const id = uuid();
    const requested = listing.booking_mode === 'request';
    const expiresAt = requested ? new Date(now.getTime() + requestTtlSeconds * 1000).toISOString() : null;
    db.prepare(
      `INSERT INTO bookings (id, quote_id, traveller_id, listing_id, host_id, check_in, check_out, guests, lines,
         total, cancellation_policy, status, idempotency_key, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      requested ? 'requested' : 'confirmed',
      idempotencyKey ?? null,
      now.toISOString(),
      expiresAt,
    );
    const night = db.prepare(
      'INSERT INTO booked_nights (listing_id, night, booking_id, held_until) VALUES (?, ?, ?, ?)',
    );
    for (const date of nightsOf(quote.check_in, quote.check_out)) night.run(quote.listing_id, date, id, expiresAt);
    // A request is made by its traveller; a booking confirmed at once is confirmed by nobody.
    recordEvent(db, id, requested ? 'requested' : 'confirmed', requested ? travellerId : null, now);
    if (notify) recordNotice(db, id, listing.host_id, requested ? 'booking-requested' : 'booking-confirmed', now);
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
  expires_at: string | null;
  cancelled_by: Canceller | null;
  cancelled_at: string | null;
  refundable: number | null;
}

const BOOKING_COLUMNS = `id, listing_id, traveller_id, host_id, check_in, check_out, guests, lines, total, cancellation_policy,
  status, expires_at, cancelled_by, cancelled_at, refundable`;

/** A request whose time has passed reads as expired, whatever is kept. */
function statusOf(row: BookingRow, now: Date): BookingStatus {
  if (row.status === 'requested' && row.expires_at !== null && Date.parse(row.expires_at) <= now.getTime()) {
    return 'expired';
  }
  return row.status;
}

const toBooking = (row: BookingRow, now = new Date()): Booking => ({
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
  status: statusOf(row, now),
  ...(statusOf(row, now) === 'requested' && row.expires_at !== null ? { expiresAt: row.expires_at } : {}),
  ...(row.status === 'cancelled' && row.cancelled_by !== null && row.cancelled_at !== null && row.refundable !== null
    ? {
        cancellation: { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable },
        refund: { amount: row.refundable, status: 'owed' as const },
      }
    : {}),
});

function inTransaction<T>(db: Database, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export type Decision = 'accept' | 'decline';

/**
 * The listing's host accepts a waiting request, confirming it, or declines it, freeing its nights.
 * Anyone else who sees the booking is refused with 403; a booking not waiting, or expired, with 409.
 */
export function decideRequest(
  db: Database,
  id: string,
  accountId: string,
  decision: Decision,
  now = new Date(),
): Booking {
  return inTransaction(db, () => {
    const booking = findBooking(db, id, accountId, now);
    if (booking.hostId !== accountId) throw forbidden('only the listing’s host decides a request');
    if (booking.status !== 'requested') throw conflict(`a booking that is ${booking.status} is not to be decided`);
    if (decision === 'accept') {
      db.prepare(`UPDATE bookings SET status = 'confirmed', expires_at = NULL WHERE id = ?`).run(id);
      db.prepare('UPDATE booked_nights SET held_until = NULL WHERE booking_id = ?').run(id);
      recordEvent(db, id, 'confirmed', accountId, now);
    } else {
      db.prepare(`UPDATE bookings SET status = 'declined', expires_at = NULL WHERE id = ?`).run(id);
      db.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(id);
      recordEvent(db, id, 'declined', accountId, now);
    }
    return findBooking(db, id, accountId, now);
  });
}

/**
 * The booking's traveller or the listing's host cancels a confirmed booking, once: what is refundable
 * is kept with it, owed back, and its nights are free again. To anyone else the booking does not exist
 * (404); a booking not confirmed, or whose stay is over, is refused with 409.
 */
export function cancelBooking(db: Database, id: string, accountId: string, now = new Date()): Booking {
  return inTransaction(db, () => {
    const booking = findBooking(db, id, accountId, now);
    // findBooking answers only the traveller and the host.
    const by: Canceller = booking.travellerId === accountId ? 'traveller' : 'host';
    if (booking.status !== 'confirmed') throw conflict(`a booking that is ${booking.status} is not to be cancelled`);
    const today = now.toISOString().slice(0, 10);
    if (booking.checkOut <= today) throw conflict('the stay is over');
    const refundable = refundableAmount(booking, by, today);
    db.prepare(
      `UPDATE bookings SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, refundable = ? WHERE id = ?`,
    ).run(by, now.toISOString(), refundable, id);
    db.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(id);
    recordEvent(db, id, 'cancelled', accountId, now);
    return findBooking(db, id, accountId, now);
  });
}

/**
 * The booking as `viewerId` sees it: once it has been confirmed (it is confirmed, or cancelled, which only a
 * confirmed booking can be), with the other party's email; a request, declined or expired, without.
 */
function withContact(db: Database, booking: Booking, viewerId: string): Booking {
  if (booking.status !== 'confirmed' && booking.status !== 'cancelled') return booking;
  const otherId = viewerId === booking.travellerId ? booking.hostId : booking.travellerId;
  const row = db.prepare('SELECT email FROM accounts WHERE id = ?').get(otherId) as { email: string } | undefined;
  return row ? { ...booking, contact: { email: row.email } } : booking;
}

function bookingRowFor(db: Database, id: string, accountId: string): BookingRow {
  const row = db.prepare(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE id = ?`).get(id) as BookingRow | undefined;
  if (!row || (row.traveller_id !== accountId && row.host_id !== accountId)) throw notFound();
  return row;
}

/** The booking, for its traveller and the listing's host; to anyone else it does not exist (404). */
export function findBooking(db: Database, id: string, accountId: string, now = new Date()): Booking {
  return withContact(db, toBooking(bookingRowFor(db, id, accountId), now), accountId);
}

/**
 * Every change of the booking's state, the oldest first, for its traveller and the listing's host; to anyone
 * else it does not exist (404). A request whose time has passed ends with `expired`, by nobody, at that time.
 */
export function bookingHistory(db: Database, id: string, accountId: string, now = new Date()): BookingEvent[] {
  const row = bookingRowFor(db, id, accountId);
  const events = (
    db
      .prepare('SELECT status, by_account_id, at FROM booking_events WHERE booking_id = ? ORDER BY seq')
      .all(id) as unknown as { status: BookingStatus; by_account_id: string | null; at: string }[]
  ).map(event => ({ status: event.status, by: event.by_account_id, at: event.at }));
  if (statusOf(row, now) === 'expired' && row.expires_at !== null) {
    events.push({ status: 'expired', by: null, at: row.expires_at });
  }
  return events;
}

/** The traveller's bookings, the most recently made first. */
export function bookingsOf(db: Database, travellerId: string): Booking[] {
  const rows = db
    .prepare(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE traveller_id = ? ORDER BY seq DESC`)
    .all(travellerId) as unknown as BookingRow[];
  return rows.map(row => withContact(db, toBooking(row), travellerId));
}

/** The listing's bookings, for its host, the most recently made first. */
export function bookingsOfListing(db: Database, listingId: string, accountId: string): Booking[] {
  ownListing(db, listingId, accountId);
  const rows = db
    .prepare(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE listing_id = ? ORDER BY seq DESC`)
    .all(listingId) as unknown as BookingRow[];
  return rows.map(row => withContact(db, toBooking(row), accountId));
}
