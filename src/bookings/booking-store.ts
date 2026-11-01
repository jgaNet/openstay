import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database';
import { nightsBetween } from '../listings/dates';
import type { CancellationPolicy } from '../listings/listing';
import type { Quote, QuoteLine } from '../quotes/quote';
import type { Booking, BookingStatus, Cancellation, CancelledBy } from './booking';
import { expireRequests } from './request-expiry';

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
  cancelled_by: CancelledBy | null;
  cancelled_at: string | null;
  refundable: number | null;
}

/**
 * What a booking is made of: the quote it is made from, who made it, and the key the traveller sent, if any. With
 * `requestExpiresAt` it is a request, waiting until then for its host; without it, the stay is confirmed at once.
 */
export interface NewBooking {
  readonly quote: Quote;
  readonly travellerId: string;
  readonly hostId: string;
  readonly idempotencyKey?: string;
  readonly requestExpiresAt?: string;
}

function toBooking(row: BookingRow): Booking {
  const booking: Booking = {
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
  };
  if (row.status === 'requested' && row.expires_at !== null) {
    return { ...booking, expiresAt: row.expires_at };
  }
  if (row.status === 'cancelled' && row.cancelled_by !== null && row.cancelled_at !== null && row.refundable !== null) {
    return {
      ...booking,
      cancellation: { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable },
      refund: { amount: row.refundable, status: 'owed' },
    };
  }
  return booking;
}

/**
 * Reads and writes bookings, and the nights they take, in the database. A booking is written once; after that only its
 * status changes, when its request is accepted, declined or expires. Its stay never changes. Every read first expires the
 * requests whose time has run out.
 */
export class BookingStore {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * Runs `work` in one write transaction, so that what `work` checks about the nights, the listing and the keys is still
   * true when it writes. Within it, `create` may throw a unique violation when a night was taken in the meantime.
   */
  transaction<T>(work: () => T): T {
    return transaction(this.db, work);
  }

  /**
   * Keeps the booking and takes each of its nights, and returns its id. A request takes its nights until it is decided
   * or expires. Call it inside `transaction`. A night already booked for the listing makes it throw a unique violation,
   * and then nothing is kept.
   */
  create(booking: NewBooking): string {
    expireRequests(this.db);
    const id = randomUUID();
    const { quote } = booking;
    this.db
      .prepare(
        `INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, lines, total,
                               cancellation_policy, status, idempotency_key, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        quote.id,
        quote.listingId,
        booking.travellerId,
        booking.hostId,
        quote.checkIn,
        quote.checkOut,
        quote.guests,
        JSON.stringify(quote.lines),
        quote.total,
        quote.cancellationPolicy,
        booking.requestExpiresAt === undefined ? 'confirmed' : 'requested',
        booking.idempotencyKey ?? null,
        new Date().toISOString(),
        booking.requestExpiresAt ?? null,
      );
    const takeNight = this.db.prepare('INSERT INTO booked_nights (listing_id, night, booking_id) VALUES (?, ?, ?)');
    for (const night of nightsBetween(quote.checkIn, quote.checkOut)) {
      takeNight.run(quote.listingId, night, id);
    }
    return id;
  }

  /** Confirms a waiting request: the stay is booked, and keeps its nights. Call it inside `transaction`. */
  confirm(id: string): void {
    this.db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(id);
  }

  /** Declines a waiting request: its nights are free again. Call it inside `transaction`. */
  decline(id: string): void {
    this.db.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(id);
    this.db.prepare("UPDATE bookings SET status = 'declined' WHERE id = ?").run(id);
  }

  /**
   * Cancels a confirmed booking: its nights are free again, and the cancellation, with what is owed back, is kept. Call
   * it inside `transaction`.
   */
  cancel(id: string, cancellation: Cancellation): void {
    this.db.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(id);
    this.db
      .prepare(
        "UPDATE bookings SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, refundable = ? WHERE id = ?",
      )
      .run(cancellation.by, cancellation.at, cancellation.refundable, id);
  }

  find(id: string): Booking | undefined {
    expireRequests(this.db);
    const row = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as BookingRow | undefined;
    return row && toBooking(row);
  }

  /** The booking the traveller made with `key`, if there is one. Keys are the traveller's own: another's are not seen. */
  findByIdempotencyKey(travellerId: string, key: string): Booking | undefined {
    expireRequests(this.db);
    const row = this.db
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? AND idempotency_key = ?')
      .get(travellerId, key) as BookingRow | undefined;
    return row && toBooking(row);
  }

  /** The traveller's bookings, the most recently made first. */
  listByTraveller(travellerId: string): Booking[] {
    expireRequests(this.db);
    const rows = this.db
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(travellerId) as unknown as BookingRow[];
    return rows.map(toBooking);
  }

  /** The bookings of a listing, the most recently made first. */
  listByListing(listingId: string): Booking[] {
    expireRequests(this.db);
    const rows = this.db
      .prepare('SELECT * FROM bookings WHERE listing_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(listingId) as unknown as BookingRow[];
    return rows.map(toBooking);
  }
}
