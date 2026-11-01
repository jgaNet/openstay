import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IBookings } from '@Contexts/Booking/Application/Ports/IBookings';
import { BookingReadModel } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';
import {
  Booking,
  BookingSnapshot,
  BookingStatus,
  Cancellation,
  Refund,
} from '@Contexts/Booking/Domain/Booking/Booking';
import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';
import { QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

type BookingRow = {
  id: string;
  quote_id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  nights: number;
  lines: string;
  total: number;
  cancellation_policy: string;
  status: BookingStatus;
  expires_at: string | null;
  cancelled_by: CancelledBy | null;
  cancelled_at: string | null;
  refundable: number | null;
  refund_owed: number;
  idempotency_key: string | null;
  created_at: string;
  version: number;
};

const COLUMNS = `id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines, total,
  cancellation_policy, status, expires_at, cancelled_by, cancelled_at, refundable, refund_owed, idempotency_key,
  created_at, version`;

/**
 * The bookings in the application's database: one row per booking, saved over the version it was read at (ADR 8). The most
 * recently made first is the rowid order of a write, which only one transaction at a time makes (SqliteDatabase). A
 * traveller's key is unique per traveller, so a second booking with the same key is a lost race: it is a conflict, and the
 * handler re-reads and answers the first (ADR 7).
 */
export class SqliteBookings implements IBookings, IBookingQueries {
  constructor(private database: SqliteDatabase) {
    const connection = database.connection;
    connection.exec(`
      CREATE TABLE IF NOT EXISTS bookings (
        id TEXT PRIMARY KEY,
        quote_id TEXT NOT NULL,
        listing_id TEXT NOT NULL,
        traveller_id TEXT NOT NULL,
        host_id TEXT NOT NULL,
        check_in TEXT NOT NULL,
        check_out TEXT NOT NULL,
        guests INTEGER NOT NULL,
        nights INTEGER NOT NULL,
        lines TEXT NOT NULL,
        total INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL,
        status TEXT NOT NULL,
        expires_at TEXT,
        cancelled_by TEXT,
        cancelled_at TEXT,
        refundable INTEGER,
        refund_owed INTEGER NOT NULL DEFAULT 0,
        idempotency_key TEXT,
        created_at TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        UNIQUE (traveller_id, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id);
      CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id);
    `);

    // A database made before requests and cancellations existed holds only confirmed bookings, which have no time to expire
    // and no cancellation (ADR 8, ADR 9).
    const columns = (connection.prepare('PRAGMA table_info(bookings)').all() as { name: string }[]).map(c => c.name);
    if (!columns.includes('expires_at')) connection.exec('ALTER TABLE bookings ADD COLUMN expires_at TEXT;');
    if (!columns.includes('version')) {
      connection.exec('ALTER TABLE bookings ADD COLUMN version INTEGER NOT NULL DEFAULT 1;');
    }
    if (!columns.includes('cancelled_by')) connection.exec('ALTER TABLE bookings ADD COLUMN cancelled_by TEXT;');
    if (!columns.includes('cancelled_at')) connection.exec('ALTER TABLE bookings ADD COLUMN cancelled_at TEXT;');
    if (!columns.includes('refundable')) connection.exec('ALTER TABLE bookings ADD COLUMN refundable INTEGER;');
    if (!columns.includes('refund_owed')) {
      connection.exec('ALTER TABLE bookings ADD COLUMN refund_owed INTEGER NOT NULL DEFAULT 0;');
    }
  }

  async save(booking: Booking): Promise<IResult<unknown>> {
    const s = booking.toSnapshot();
    const connection = this.database.connection;
    try {
      if (s.version === 0) {
        connection
          .prepare(`INSERT INTO bookings (${COLUMNS}) VALUES (${Array(21).fill('?').join(', ')})`)
          .run(
            s.id,
            s.quoteId,
            s.listingId,
            s.travellerId,
            s.hostId,
            s.checkIn,
            s.checkOut,
            s.guests,
            s.nights,
            JSON.stringify(s.lines),
            s.total,
            s.cancellationPolicy,
            s.status,
            s.expiresAt,
            s.cancellation?.by ?? null,
            s.cancellation?.at ?? null,
            s.cancellation?.refundable ?? null,
            s.refundOwed ? 1 : 0,
            s.idempotencyKey,
            s.createdAt,
            s.version + 1,
          );
        return Result.ok();
      }

      const updated = connection
        .prepare(
          `UPDATE bookings SET status = ?, expires_at = ?, cancelled_by = ?, cancelled_at = ?, refundable = ?,
            refund_owed = ?, version = ? WHERE id = ? AND version = ?`,
        )
        .run(
          s.status,
          s.expiresAt,
          s.cancellation?.by ?? null,
          s.cancellation?.at ?? null,
          s.cancellation?.refundable ?? null,
          s.refundOwed ? 1 : 0,
          s.version + 1,
          s.id,
          s.version,
        );
      if (updated.changes === 0) {
        return Result.fail(new ConcurrencyConflictException('Booking', 'The booking changed since it was read'));
      }
    } catch (error) {
      // The traveller's key was used by another request that committed first: that is a lost race, not a crash.
      if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
        return Result.fail(new ConcurrencyConflictException('Booking', 'The key was used by another booking'));
      }
      throw error;
    }
    return Result.ok();
  }

  async load(id: string): Promise<Booking | null> {
    const row = this.database.connection.prepare(`SELECT ${COLUMNS} FROM bookings WHERE id = ?`).get(id) as
      BookingRow | undefined;
    return row ? Booking.fromSnapshot(toSnapshot(row)) : null;
  }

  async findByIdempotencyKey(travellerId: string, key: string): Promise<Booking | null> {
    const row = this.database.connection
      .prepare(`SELECT ${COLUMNS} FROM bookings WHERE traveller_id = ? AND idempotency_key = ?`)
      .get(travellerId, key) as BookingRow | undefined;
    return row ? Booking.fromSnapshot(toSnapshot(row)) : null;
  }

  async findRequestsDueBefore(at: string): Promise<Booking[]> {
    const rows = this.database.connection
      .prepare(`SELECT ${COLUMNS} FROM bookings WHERE status = 'requested' AND expires_at <= ? ORDER BY expires_at, id`)
      .all(at) as BookingRow[];
    return rows.map(row => Booking.fromSnapshot(toSnapshot(row)));
  }

  async findById(id: string): Promise<BookingReadModel | null> {
    const row = this.database.connection.prepare(`SELECT ${COLUMNS} FROM bookings WHERE id = ?`).get(id) as
      BookingRow | undefined;
    return row ? toReadModel(row) : null;
  }

  async findByTraveller(travellerId: string): Promise<BookingReadModel[]> {
    const rows = this.database.connection
      .prepare(`SELECT ${COLUMNS} FROM bookings WHERE traveller_id = ? ORDER BY rowid DESC`)
      .all(travellerId) as BookingRow[];
    return rows.map(toReadModel);
  }

  async findByListing(listingId: string): Promise<BookingReadModel[]> {
    const rows = this.database.connection
      .prepare(`SELECT ${COLUMNS} FROM bookings WHERE listing_id = ? ORDER BY rowid DESC`)
      .all(listingId) as BookingRow[];
    return rows.map(toReadModel);
  }
}

function toSnapshot(row: BookingRow): BookingSnapshot {
  return {
    id: row.id,
    quoteId: row.quote_id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    nights: row.nights,
    lines: JSON.parse(row.lines) as QuoteLine[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    status: row.status,
    expiresAt: row.expires_at,
    cancellation: cancellationOf(row),
    refundOwed: row.refund_owed === 1,
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at,
    version: row.version,
  };
}

function toReadModel(row: BookingRow): BookingReadModel {
  const cancellation = cancellationOf(row);
  // Only a cancelled booking carries its cancellation and its refund; the others read as they did before cancellations (ADR 9).
  const refund: Refund | undefined =
    cancellation && row.refund_owed === 1 ? { amount: cancellation.refundable, status: 'owed' } : undefined;
  return {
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
    expiresAt: row.expires_at,
    ...(cancellation && refund ? { cancellation, refund } : {}),
  };
}

/** What the row records of a cancellation, or null while the booking was not cancelled (ADR 9). */
function cancellationOf(row: BookingRow): Cancellation | null {
  if (row.cancelled_by === null || row.cancelled_at === null || row.refundable === null) return null;
  return { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable };
}
