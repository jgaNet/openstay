import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import { nightsOf } from '../listings/calendar';
import { requireObject, requireString } from '../fields';
import { HttpError } from '../http';
import { CancellationPolicy, Listings } from '../listings/listings';
import { QuoteLine, Quotes } from '../quotes/quotes';

const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

/** SQLite's error code for a primary key clash: a night already held by a booking. */
const SQLITE_CONSTRAINT_PRIMARYKEY = 1555;

/** A booking as the API answers it. It keeps what its quote showed, and never changes. */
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
  status: 'confirmed';
}

/**
 * The `Idempotency-Key` a booking request carries, if any: 1 to 255 characters once the spaces around it are
 * dropped. Given more than once, or blank, is `400`.
 */
export function idempotencyKeyFrom(header: string | string[] | undefined): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  if (Array.isArray(header)) {
    throw new HttpError(400, 'Idempotency-Key must be given once');
  }
  const key = header.trim();
  if (key === '' || key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new HttpError(400, `Idempotency-Key must have 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`);
  }
  return key;
}

interface BookingRow {
  id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines_json: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  status: 'confirmed';
}

function toBooking(row: BookingRow): Booking {
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    status: row.status,
  };
}

function now(): string {
  return new Date().toISOString();
}

/**
 * The bookings the application holds. Booking a quote checks its nights and holds them in one transaction that
 * starts by taking the database's write lock, so two requests for the same nights, in this process or another
 * one on the same file, are never both confirmed.
 */
export class Bookings {
  constructor(
    private readonly database: DatabaseSync,
    private readonly listings: Listings,
    private readonly quotes: Quotes,
  ) {}

  /**
   * Books the stay of a quote the signed-in account was given, and returns the booking's id. A request with an
   * idempotency key that an earlier booking by this traveller carries makes no booking: it answers that booking's id.
   * Otherwise: a quote that is someone else's, or does not exist, is `404`; an expired quote, a listing that is
   * no longer published, or a night that is blocked or booked, is `409`. A missing `quoteId` is `400`.
   */
  create(actor: Account, body: unknown, idempotencyKey: string | undefined): string {
    const quoteId = requireString(requireObject(body), 'quoteId');
    return this.inTransaction(() => {
      if (idempotencyKey !== undefined) {
        const earlier = this.database
          .prepare('SELECT id FROM bookings WHERE traveller_id = ? AND idempotency_key = ?')
          .get(actor.id, idempotencyKey) as { id: string } | undefined;
        if (earlier !== undefined) {
          return earlier.id;
        }
      }

      const quote = this.quotes.read(actor, quoteId);
      if (Date.parse(quote.validUntil) <= Date.now()) {
        throw new HttpError(409, 'the quote is no longer valid');
      }
      const listing = this.listings.find(quote.listingId)!;
      if (listing.status !== 'published') {
        throw new HttpError(409, 'the listing is no longer published');
      }
      if (this.listings.hasUnavailableNight(listing.id, quote.checkIn, quote.checkOut)) {
        throw new HttpError(409, 'one of the nights has been taken');
      }

      const id = randomUUID();
      this.database
        .prepare(
          `INSERT INTO bookings
             (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines_json,
              total, cancellation_policy, status, idempotency_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`,
        )
        .run(
          id,
          quote.id,
          listing.id,
          actor.id,
          listing.hostId,
          quote.checkIn,
          quote.checkOut,
          quote.guests,
          quote.nights,
          JSON.stringify(quote.lines),
          quote.total,
          quote.cancellationPolicy,
          idempotencyKey ?? null,
          now(),
        );
      const holdNight = this.database.prepare(
        'INSERT INTO booked_nights (listing_id, night, booking_id) VALUES (?, ?, ?)',
      );
      try {
        for (const night of nightsOf({ from: quote.checkIn, to: quote.checkOut, nights: quote.nights })) {
          holdNight.run(listing.id, night, id);
        }
      } catch (error) {
        if ((error as { errcode?: number } | null)?.errcode === SQLITE_CONSTRAINT_PRIMARYKEY) {
          throw new HttpError(409, 'one of the nights has been taken');
        }
        throw error;
      }
      return id;
    });
  }

  /** The booking, for the traveller who made it and the host of its listing. Anyone else is `404`. */
  read(actor: Account, id: string): Booking {
    const row = this.database
      .prepare('SELECT * FROM bookings WHERE id = ? AND (traveller_id = ? OR host_id = ?)')
      .get(id, actor.id, actor.id) as unknown as BookingRow | undefined;
    if (row === undefined) {
      throw new HttpError(404, 'no such booking');
    }
    return toBooking(row);
  }

  /** The traveller's own bookings, the most recently made first. */
  listMine(actor: Account): Booking[] {
    const rows = this.database
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(actor.id) as unknown as BookingRow[];
    return rows.map(toBooking);
  }

  /**
   * The bookings of a listing, the most recently made first. A listing the account cannot see is `404`;
   * one it can see but is not the host of is `403`.
   */
  listForListing(actor: Account, listingId: string): Booking[] {
    const listing = this.listings.findVisible(listingId, actor);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    if (listing.hostId !== actor.id) {
      throw new HttpError(403, 'only its host can see its bookings');
    }
    const rows = this.database
      .prepare('SELECT * FROM bookings WHERE listing_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(listingId) as unknown as BookingRow[];
    return rows.map(toBooking);
  }

  /** Runs `work` as one transaction that holds the write lock from its start. Any refusal rolls it back. */
  private inTransaction<T>(work: () => T): T {
    this.database.exec('BEGIN IMMEDIATE;');
    try {
      const result = work();
      this.database.exec('COMMIT;');
      return result;
    } catch (error) {
      this.database.exec('ROLLBACK;');
      throw error;
    }
  }
}
