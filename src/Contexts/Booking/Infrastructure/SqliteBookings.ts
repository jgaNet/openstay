import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Booking, BookingChange, BookingSnapshot } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { ConditionsVersionSnapshot } from '@Contexts/Booking/Domain/Booking/ConditionsVersion';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { HouseRules, QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { UNSET_HOUSE_RULES_JSON } from './SqliteQuotes';

/**
 * One row a booking, its lines kept as the quote showed them. The traveller's key is unique for the traveller, so that
 * of two requests with one key, on any server sharing the file, only one booking is ever made.
 */
export const BOOKINGS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS bookings (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    house_rules_json TEXT NOT NULL DEFAULT ${UNSET_HOUSE_RULES_JSON},
    lines_json TEXT NOT NULL,
    idempotency_key TEXT,
    made_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed',
    expires_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS bookings_traveller_key ON bookings (traveller_id, idempotency_key);
  CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id);
  CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id);
`;

/** The status and the expiry came after the first bookings, all of which were confirmed at once: they get that status and no expiry. */
const STATUS_COLUMNS = `
  ALTER TABLE bookings ADD COLUMN status TEXT NOT NULL DEFAULT 'confirmed';
  ALTER TABLE bookings ADD COLUMN expires_at TEXT;
`;

/** The house rules came after the first bookings: a booking made before them keeps the unset rules, as its quote showed them. */
const HOUSE_RULES_COLUMN = `ALTER TABLE bookings ADD COLUMN house_rules_json TEXT NOT NULL DEFAULT ${UNSET_HOUSE_RULES_JSON};`;

/** The cancellation came last: a booking made before it has none, and is not cancelled. */
const CANCELLATION_COLUMNS = `
  ALTER TABLE bookings ADD COLUMN cancelled_by TEXT;
  ALTER TABLE bookings ADD COLUMN cancelled_at TEXT;
  ALTER TABLE bookings ADD COLUMN refundable INTEGER;
`;

/** The payment came last: a booking made before it has no payment, and is not paid (ADR 32). */
const PAID_COLUMN = `ALTER TABLE bookings ADD COLUMN paid_at TEXT;`;

/** The sweep looks for the requests still waiting, by when they expire: an index on the two. */
const WAITING_INDEX = `CREATE INDEX IF NOT EXISTS bookings_waiting ON bookings (status, expires_at);`;

/** The deadline came last: a booking made before it has none, and never lapses (ADR 34). */
const DUE_BY_COLUMN = `ALTER TABLE bookings ADD COLUMN due_by TEXT;`;

/** The lapse sweep looks for the confirmed bookings past their deadline: an index on the status and the deadline. */
const DUE_INDEX = `CREATE INDEX IF NOT EXISTS bookings_due ON bookings (status, due_by);`;

/**
 * The city came with the tourist tax (ADR 42): a booking made before it has none, and its tax is counted for no city. Nothing
 * else is known of its city, so none is guessed.
 */
const CITY_COLUMN = `ALTER TABLE bookings ADD COLUMN city TEXT;`;

/**
 * Every change of a booking's state, with the account that made it (null for nobody) and when, in the order it happened
 * (the rowid). Written with the booking, in the same transaction. A read model of the booking's own facts (ADR 10).
 */
export const HISTORY_SCHEMA = `
  CREATE TABLE IF NOT EXISTS booking_history (
    booking_id TEXT NOT NULL,
    status TEXT NOT NULL,
    by_account TEXT,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS booking_history_by_booking ON booking_history (booking_id);
`;

/**
 * The history came after the bookings: each booking made before it gets one entry, the state it was in, with the account
 * the store knew acted (the traveller who requested, the host who declined, the one who cancelled) and the time it knew
 * (when it expired, when it was cancelled, otherwise when it was made). A confirmed booking's acting account is not known
 * and is null. Run once, when the table is first created.
 */
const HISTORY_BACKFILL = `
  INSERT INTO booking_history (booking_id, status, by_account, at)
  SELECT
    id,
    status,
    CASE
      WHEN status = 'requested' THEN traveller_id
      WHEN status = 'declined' THEN host_id
      WHEN status = 'cancelled' THEN CASE WHEN cancelled_by = 'host' THEN host_id ELSE traveller_id END
      ELSE NULL
    END,
    CASE
      WHEN status = 'expired' AND expires_at IS NOT NULL THEN expires_at
      WHEN status = 'cancelled' AND cancelled_at IS NOT NULL THEN cancelled_at
      ELSE made_at
    END
  FROM bookings;
`;

/**
 * Every version of a booking's conditions: the dates, guests, lines, policy and house rules it was under, from `since`, by
 * the account `by_account`. Written with the booking, in the same transaction, and never changed (ADR 28).
 */
export const CONDITIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS booking_conditions (
    booking_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    since TEXT NOT NULL,
    by_account TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    house_rules_json TEXT NOT NULL,
    lines_json TEXT NOT NULL,
    PRIMARY KEY (booking_id, version)
  );
`;

/**
 * The conditions came after the bookings: each booking made before them gets one version, the conditions it stands on
 * now, from when it was last changed (the last `changed` step of its history, by the traveller who changed it), or, for a
 * booking never changed, from when it was made, by its traveller. A booking changed before this feature has no version
 * from before that change: the store kept the new dates only, not the old ones (ADR 28). Run once, when the table is created.
 */
const CONDITIONS_BACKFILL = `
  INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, cancellation_policy, house_rules_json, lines_json)
  SELECT
    b.id,
    1,
    COALESCE((SELECT h.at FROM booking_history h WHERE h.booking_id = b.id AND h.status = 'changed' ORDER BY h.rowid DESC LIMIT 1), b.made_at),
    COALESCE((SELECT h.by_account FROM booking_history h WHERE h.booking_id = b.id AND h.status = 'changed' ORDER BY h.rowid DESC LIMIT 1), b.traveller_id),
    b.check_in,
    b.check_out,
    b.guests,
    b.cancellation_policy,
    b.house_rules_json,
    b.lines_json
  FROM bookings b;
`;

export type ConditionsRow = {
  booking_id: string;
  version: number;
  since: string;
  by_account: string;
  check_in: string;
  check_out: string;
  guests: number;
  cancellation_policy: string;
  house_rules_json: string;
  lines_json: string;
};

/** The versions of one booking's conditions as stored, oldest first. Shared by the repository and the queries. */
export function conditionsOf(database: SqliteDatabase, bookingId: string): ConditionsVersionSnapshot[] {
  const rows = database.connection
    .prepare('SELECT * FROM booking_conditions WHERE booking_id = ? ORDER BY version ASC')
    .all(bookingId) as ConditionsRow[];
  return rows.map(row => ({
    version: row.version,
    since: row.since,
    by: row.by_account,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules_json) as HouseRules,
  }));
}

export type BookingRow = {
  id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  cancellation_policy: string;
  house_rules_json: string;
  lines_json: string;
  idempotency_key: string | null;
  made_at: string;
  status: BookingStatus;
  expires_at: string | null;
  cancelled_by: 'traveller' | 'host' | null;
  cancelled_at: string | null;
  refundable: number | null;
  paid_at: string | null;
  due_by: string | null;
  city: string | null;
  version: number;
};

/**
 * The bookings in the database. A booking is written when it is made, at version 0 and stored at 1; each decision after
 * that is stored at the version it was read at plus one, and only if the row is still at that version. A key the
 * traveller already booked with is a conflict, re-decided from a fresh read as the booking that key made.
 */
export class SqliteBookings implements IBookingRepository {
  constructor(private readonly database: SqliteDatabase) {
    const { connection } = database;
    connection.exec(BOOKINGS_SCHEMA);
    const columns = (connection.prepare('PRAGMA table_info(bookings)').all() as { name: string }[]).map(c => c.name);
    if (!columns.includes('status')) connection.exec(STATUS_COLUMNS);
    if (!columns.includes('house_rules_json')) connection.exec(HOUSE_RULES_COLUMN);
    if (!columns.includes('cancelled_by')) connection.exec(CANCELLATION_COLUMNS);
    if (!columns.includes('paid_at')) connection.exec(PAID_COLUMN);
    if (!columns.includes('due_by')) connection.exec(DUE_BY_COLUMN);
    if (!columns.includes('city')) connection.exec(CITY_COLUMN);
    connection.exec(WAITING_INDEX);
    connection.exec(DUE_INDEX);
    const hadHistory = connection
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'booking_history'")
      .get();
    connection.exec(HISTORY_SCHEMA);
    if (!hadHistory) connection.exec(HISTORY_BACKFILL);
    const hadConditions = connection
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'booking_conditions'")
      .get();
    connection.exec(CONDITIONS_SCHEMA);
    if (!hadConditions) connection.exec(CONDITIONS_BACKFILL);
  }

  async findById(id: string): Promise<Booking | null> {
    const row = this.database.connection.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as
      BookingRow | undefined;
    return row ? this.#booking(row) : null;
  }

  async findByTravellerAndKey(travellerId: string, key: string): Promise<Booking | null> {
    const row = this.database.connection
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? AND idempotency_key = ?')
      .get(travellerId, key) as BookingRow | undefined;
    return row ? this.#booking(row) : null;
  }

  async findRequestsPastTime(at: Date, limit: number): Promise<Booking[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT * FROM bookings
          WHERE status = 'requested' AND expires_at <= ?
          ORDER BY expires_at ASC, rowid ASC
          LIMIT ?`,
      )
      .all(at.toISOString(), limit) as BookingRow[];
    return rows.map(row => this.#booking(row));
  }

  async findUnpaidPastDue(at: Date, limit: number): Promise<Booking[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT * FROM bookings
          WHERE status = 'confirmed' AND paid_at IS NULL AND due_by IS NOT NULL AND due_by <= ?
          ORDER BY due_by ASC, rowid ASC
          LIMIT ?`,
      )
      .all(at.toISOString(), limit) as BookingRow[];
    return rows.map(row => this.#booking(row));
  }

  async save(booking: Booking): Promise<IResult<undefined>> {
    const { connection } = this.database;
    const s = booking.toSnapshot();
    const conflict = (message: string) =>
      Result.fail(new ConcurrencyConflictException('Booking', message, { id: s.id }));

    if (booking.version === 0) {
      try {
        connection
          .prepare(
            'INSERT INTO bookings (id, listing_id, traveller_id, host_id, city, check_in, check_out, guests, cancellation_policy, house_rules_json, lines_json, idempotency_key, made_at, status, expires_at, due_by, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
          )
          .run(
            s.id,
            s.listingId,
            s.travellerId,
            s.hostId,
            s.city,
            s.checkIn,
            s.checkOut,
            s.guests,
            s.cancellationPolicy,
            JSON.stringify(s.houseRules),
            JSON.stringify(s.lines),
            s.idempotencyKey,
            s.madeAt,
            s.status,
            s.expiresAt,
            s.dueBy,
          );
      } catch (error) {
        if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) {
          return conflict('The traveller already booked with this key');
        }
        throw error;
      }
      this.#writeChanges(s.id, booking.changes());
      this.#writeConditions(s.id, booking.newConditions());
      return Result.ok();
    }

    const { changes } = connection
      .prepare(
        `UPDATE bookings
            SET status = ?, expires_at = ?, cancelled_by = ?, cancelled_at = ?, refundable = ?, paid_at = ?, due_by = ?,
                check_in = ?, check_out = ?, lines_json = ?, version = ?
          WHERE id = ? AND version = ?`,
      )
      .run(
        s.status,
        s.expiresAt,
        s.cancellation?.by ?? null,
        s.cancellation?.at ?? null,
        s.cancellation?.refundable ?? null,
        s.paidAt,
        s.dueBy,
        s.checkIn,
        s.checkOut,
        JSON.stringify(s.lines),
        booking.version + 1,
        s.id,
        booking.version,
      );
    if (changes === 0) return conflict('The booking changed since it was read');
    this.#writeChanges(s.id, booking.changes());
    this.#writeConditions(s.id, booking.newConditions());
    return Result.ok();
  }

  #booking(row: BookingRow): Booking {
    return Booking.fromSnapshot(toSnapshot(row, conditionsOf(this.database, row.id)));
  }

  #writeChanges(bookingId: string, changes: BookingChange[]) {
    const insert = this.database.connection.prepare(
      'INSERT INTO booking_history (booking_id, status, by_account, at) VALUES (?, ?, ?, ?)',
    );
    for (const change of changes) insert.run(bookingId, change.status, change.by, change.at);
  }

  /** The versions begun since the booking was read or made: stored once each, never changed after. */
  #writeConditions(bookingId: string, versions: ConditionsVersionSnapshot[]) {
    const insert = this.database.connection.prepare(
      `INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, cancellation_policy, house_rules_json, lines_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const v of versions) {
      insert.run(
        bookingId,
        v.version,
        v.since,
        v.by,
        v.checkIn,
        v.checkOut,
        v.guests,
        v.cancellationPolicy,
        JSON.stringify(v.houseRules),
        JSON.stringify(v.lines),
      );
    }
  }
}

function toSnapshot(row: BookingRow, conditions: ConditionsVersionSnapshot[]): BookingSnapshot {
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    city: row.city,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules_json) as HouseRules,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    idempotencyKey: row.idempotency_key,
    madeAt: row.made_at,
    status: row.status,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    dueBy: row.due_by,
    cancellation:
      row.cancelled_by === null || row.cancelled_at === null || row.refundable === null
        ? null
        : { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable },
    conditions,
    version: row.version,
  };
}
