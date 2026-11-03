import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IBookings } from '@Contexts/Booking/Application/Ports/IBookings';
import { BookingConditionsEntry } from '@Contexts/Booking/Application/ReadModel/BookingConditionsEntry';
import { BookingHistoryEntry } from '@Contexts/Booking/Application/ReadModel/BookingHistoryEntry';
import { BookingReadModel } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';
import {
  Booking,
  BookingSnapshot,
  ConditionsVersion,
  BookingStatus,
  Cancellation,
  HistoryStatus,
  Refund,
  StatusChange,
} from '@Contexts/Booking/Domain/Booking/Booking';
import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';
import { DEFAULT_HOUSE_RULES, HouseRules, QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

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
  house_rules: string;
  status: BookingStatus;
  expires_at: string | null;
  cancelled_by: CancelledBy | null;
  cancelled_at: string | null;
  refundable: number | null;
  refund_owed: number;
  paid: number;
  payment_due_by: string | null;
  idempotency_key: string | null;
  created_at: string;
  version: number;
};

type HistoryRow = { status: HistoryStatus; by_account: string | null; at: string };

type ConditionsRow = {
  version: number;
  since: string;
  by_account: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  total: number;
  cancellation_policy: string;
  house_rules: string;
};

const COLUMNS = `id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines, total,
  cancellation_policy, status, expires_at, cancelled_by, cancelled_at, refundable, refund_owed, idempotency_key,
  created_at, version, house_rules, paid, payment_due_by`;

/**
 * The bookings in the application's database: one row per booking, saved over the version it was read at (ADR 8), and one row per
 * change of its state, kept in the same transaction as the save that made it (ADR 10). The most recently made first is the rowid
 * order of a write, which only one transaction at a time makes (SqliteDatabase). A traveller's key is unique per traveller, so a
 * second booking with the same key is a lost race: it is a conflict, and the handler re-reads and answers the first (ADR 7).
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
        house_rules TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}',
        paid INTEGER NOT NULL DEFAULT 0,
        payment_due_by TEXT,
        UNIQUE (traveller_id, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id);
      CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id);
      CREATE TABLE IF NOT EXISTS booking_history (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id TEXT NOT NULL,
        status TEXT NOT NULL,
        by_account TEXT,
        at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS booking_history_by_booking ON booking_history (booking_id);
      CREATE TABLE IF NOT EXISTS booking_conditions (
        booking_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        since TEXT NOT NULL,
        by_account TEXT NOT NULL,
        check_in TEXT NOT NULL,
        check_out TEXT NOT NULL,
        guests INTEGER NOT NULL,
        lines TEXT NOT NULL,
        total INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL,
        house_rules TEXT NOT NULL,
        PRIMARY KEY (booking_id, version)
      );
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
    // A booking made before house rules existed was made under the rules a listing has until its host declares them (ADR 15).
    if (!columns.includes('house_rules')) {
      connection.exec(
        `ALTER TABLE bookings ADD COLUMN house_rules TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}';`,
      );
    }

    // A booking made before payments existed is not paid (ADR 32).
    if (!columns.includes('paid')) connection.exec('ALTER TABLE bookings ADD COLUMN paid INTEGER NOT NULL DEFAULT 0;');
    // A booking made before its payment had a deadline has none, and is never lapsed for it (ADR 34).
    if (!columns.includes('payment_due_by')) connection.exec('ALTER TABLE bookings ADD COLUMN payment_due_by TEXT;');

    // A booking made before its history was kept has no history: it gets one entry, the state it is in now, so that its history
    // starts from there (ADR 10). The time is the one the database knows: a cancellation's, or else the creation's; who acted is the
    // account the row names, and nobody when no one did. Only bookings with no history are given one, so this runs once.
    connection.exec(`
      INSERT INTO booking_history (booking_id, status, by_account, at)
      SELECT id, status,
        CASE
          WHEN status = 'cancelled' AND cancelled_by = 'traveller' THEN traveller_id
          WHEN status = 'cancelled' AND cancelled_by = 'host' THEN host_id
          WHEN status = 'declined' THEN host_id
          WHEN status = 'requested' THEN traveller_id
          ELSE NULL
        END,
        COALESCE(cancelled_at, created_at)
      FROM bookings
      WHERE NOT EXISTS (SELECT 1 FROM booking_history WHERE booking_id = bookings.id)
      ORDER BY created_at, id;
    `);

    // The conditions a booking was under are kept with each version (ADR 29). A booking made before they were kept has its first version
    // now: the quote it was booked from, as it was given, when the database still holds that quote (the module makes the quotes first);
    // otherwise its own row, which is exact for a booking nobody changed and is the only one this can give to a booking whose quote is gone. A booking changed before they were kept has, as its latest
    // version, the stay it was changed to, given when its last change was made. What was changed in between is not recoverable. Only
    // bookings with no version get one, so each step runs once.
    const quotesKept =
      connection.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'quotes'").get() !== undefined;
    connection.exec(
      quotesKept
        ? `INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, lines, total,
             cancellation_policy, house_rules)
           SELECT b.id, 1, b.created_at, b.traveller_id,
             COALESCE(q.check_in, b.check_in), COALESCE(q.check_out, b.check_out), b.guests,
             COALESCE(q.lines, b.lines), COALESCE(q.total, b.total),
             COALESCE(q.cancellation_policy, b.cancellation_policy), COALESCE(q.house_rules, b.house_rules)
           FROM bookings b LEFT JOIN quotes q ON q.id = b.quote_id
           WHERE NOT EXISTS (SELECT 1 FROM booking_conditions c WHERE c.booking_id = b.id)
             AND (q.id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM booking_history h WHERE h.booking_id = b.id AND h.status = 'changed'))
           ORDER BY b.created_at, b.id;`
        : `INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, lines, total,
             cancellation_policy, house_rules)
           SELECT id, 1, created_at, traveller_id, check_in, check_out, guests, lines, total, cancellation_policy, house_rules
           FROM bookings
           WHERE NOT EXISTS (SELECT 1 FROM booking_conditions c WHERE c.booking_id = bookings.id)
             AND NOT EXISTS (SELECT 1 FROM booking_history h WHERE h.booking_id = bookings.id AND h.status = 'changed')
           ORDER BY created_at, id;`,
    );
    connection.exec(`
      INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, lines, total,
        cancellation_policy, house_rules)
      SELECT b.id, 2,
        (SELECT MAX(h.at) FROM booking_history h WHERE h.booking_id = b.id AND h.status = 'changed'),
        b.traveller_id, b.check_in, b.check_out, b.guests, b.lines, b.total, b.cancellation_policy, b.house_rules
      FROM bookings b
      WHERE EXISTS (SELECT 1 FROM booking_history h WHERE h.booking_id = b.id AND h.status = 'changed')
        AND EXISTS (SELECT 1 FROM booking_conditions c WHERE c.booking_id = b.id AND c.version = 1)
        AND NOT EXISTS (SELECT 1 FROM booking_conditions c WHERE c.booking_id = b.id AND c.version = 2)
      ORDER BY b.created_at, b.id;
    `);
  }

  /**
   * Stores a new booking, or saves a booking over the version it was read at, and keeps the changes of its state the aggregate made, in
   * the transaction of the save (ADR 8, ADR 10). A refused save keeps nothing.
   */
  async save(booking: Booking): Promise<IResult<unknown>> {
    const s = booking.toSnapshot();
    const connection = this.database.connection;
    try {
      if (s.version === 0) {
        connection
          .prepare(`INSERT INTO bookings (${COLUMNS}) VALUES (${Array(24).fill('?').join(', ')})`)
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
            JSON.stringify(s.houseRules),
            s.paid ? 1 : 0,
            s.paymentDueBy,
          );
      } else {
        const updated = connection
          .prepare(
            `UPDATE bookings SET check_in = ?, check_out = ?, nights = ?, lines = ?, total = ?, status = ?, expires_at = ?,
              cancelled_by = ?, cancelled_at = ?, refundable = ?, refund_owed = ?, paid = ?, payment_due_by = ?, version = ? WHERE id = ? AND version = ?`,
          )
          .run(
            s.checkIn,
            s.checkOut,
            s.nights,
            JSON.stringify(s.lines),
            s.total,
            s.status,
            s.expiresAt,
            s.cancellation?.by ?? null,
            s.cancellation?.at ?? null,
            s.cancellation?.refundable ?? null,
            s.refundOwed ? 1 : 0,
            s.paid ? 1 : 0,
            s.paymentDueBy,
            s.version + 1,
            s.id,
            s.version,
          );
        if (updated.changes === 0) {
          return Result.fail(new ConcurrencyConflictException('Booking', 'The booking changed since it was read'));
        }
      }
    } catch (error) {
      // The traveller's key was used by another request that committed first: that is a lost race, not a crash.
      if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
        return Result.fail(new ConcurrencyConflictException('Booking', 'The key was used by another booking'));
      }
      throw error;
    }
    this.keepChanges(s.id, booking.pullStatusChanges());
    this.keepConditions(s.id, booking.pullConditionsVersions());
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

  async findUnpaidDueBefore(at: string): Promise<Booking[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT ${COLUMNS} FROM bookings WHERE status = 'confirmed' AND paid = 0 AND payment_due_by IS NOT NULL AND payment_due_by <= ? ORDER BY payment_due_by, id`,
      )
      .all(at) as BookingRow[];
    return rows.map(row => Booking.fromSnapshot(toSnapshot(row)));
  }

  async findById(id: string): Promise<BookingReadModel | null> {
    const row = this.database.connection.prepare(`SELECT ${COLUMNS} FROM bookings WHERE id = ?`).get(id) as
      BookingRow | undefined;
    return row ? toReadModel(row) : null;
  }

  async historyOf(bookingId: string): Promise<BookingHistoryEntry[]> {
    const rows = this.database.connection
      .prepare('SELECT status, by_account, at FROM booking_history WHERE booking_id = ? ORDER BY seq')
      .all(bookingId) as HistoryRow[];
    return rows.map(row => ({ status: row.status, by: row.by_account, at: row.at }));
  }

  async conditionsOf(bookingId: string): Promise<BookingConditionsEntry[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT version, since, by_account, check_in, check_out, guests, lines, total, cancellation_policy, house_rules
         FROM booking_conditions WHERE booking_id = ? ORDER BY version`,
      )
      .all(bookingId) as ConditionsRow[];
    return rows.map(row => ({
      version: row.version,
      since: row.since,
      by: row.by_account,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      lines: JSON.parse(row.lines) as QuoteLine[],
      total: row.total,
      cancellationPolicy: row.cancellation_policy,
      houseRules: JSON.parse(row.house_rules) as HouseRules,
    }));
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

  async findByListingsBetween(listingIds: string[], from: string, to: string): Promise<BookingReadModel[]> {
    if (listingIds.length === 0) return [];
    // A stay shares a night with the range when it starts before the range ends and ends after the range starts (ADR 25).
    const marks = listingIds.map(() => '?').join(', ');
    const rows = this.database.connection
      .prepare(
        `SELECT ${COLUMNS} FROM bookings WHERE listing_id IN (${marks}) AND status IN ('requested', 'confirmed')
           AND check_in < ? AND check_out > ? ORDER BY check_in, listing_id, id`,
      )
      .all(...listingIds, to, from) as BookingRow[];
    return rows.map(toReadModel);
  }

  /**
   * Appends the versions of conditions a save made, numbered after the versions the booking already holds, in the transaction of the
   * save that made them (ADR 29).
   */
  private keepConditions(bookingId: string, versions: ConditionsVersion[]): void {
    const connection = this.database.connection;
    const last = connection
      .prepare('SELECT COALESCE(MAX(version), 0) AS last FROM booking_conditions WHERE booking_id = ?')
      .get(bookingId) as { last: number };
    const insert = connection.prepare(
      `INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, lines, total,
         cancellation_policy, house_rules)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    versions.forEach((version, index) => {
      insert.run(
        bookingId,
        last.last + index + 1,
        version.since,
        version.by,
        version.checkIn,
        version.checkOut,
        version.guests,
        JSON.stringify(version.lines),
        version.total,
        version.cancellationPolicy,
        JSON.stringify(version.houseRules),
      );
    });
  }

  /** Appends the changes of state a save made, in the order they happened, to the booking's history (ADR 10). */
  private keepChanges(bookingId: string, changes: StatusChange[]): void {
    const insert = this.database.connection.prepare(
      'INSERT INTO booking_history (booking_id, status, by_account, at) VALUES (?, ?, ?, ?)',
    );
    for (const change of changes) {
      insert.run(bookingId, change.status, change.by, change.at);
    }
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
    houseRules: JSON.parse(row.house_rules) as HouseRules,
    status: row.status,
    expiresAt: row.expires_at,
    cancellation: cancellationOf(row),
    refundOwed: row.refund_owed === 1,
    paid: row.paid === 1,
    paymentDueBy: row.payment_due_by,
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
    houseRules: JSON.parse(row.house_rules) as HouseRules,
    status: row.status,
    expiresAt: row.expires_at,
    ...(row.payment_due_by === null ? {} : { paymentDueBy: row.payment_due_by }),
    ...(cancellation && refund ? { cancellation, refund } : {}),
  };
}

/** What the row records of a cancellation, or null while the booking was not cancelled (ADR 9). */
function cancellationOf(row: BookingRow): Cancellation | null {
  if (row.cancelled_by === null || row.cancelled_at === null || row.refundable === null) return null;
  return { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable };
}
