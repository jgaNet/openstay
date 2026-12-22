import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { BookedEvent, Booking, BookingChange, BookingSnapshot } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { PaidBy } from '@Contexts/Booking/Domain/Booking/BookingEvents';
import { ConditionsVersionSnapshot } from '@Contexts/Booking/Domain/Booking/ConditionsVersion';
import { BookingSourceName } from '@Contexts/Booking/Domain/Booking/BookingSource';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { HouseRules, QuoteLine, QuoteNight } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { UNSET_HOUSE_RULES_JSON } from './PostgresQuotes';

/**
 * One row a booking, its lines kept as the quote showed them. The traveller's key is unique for the traveller, so that
 * of two requests with one key, on any server sharing the database, only one booking is ever made. `seq` is the order
 * the rows were stored in (the insertion order), kept for the lists that read the most recent first.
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
    version INTEGER NOT NULL,
    seq BIGSERIAL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS bookings_traveller_key ON bookings (traveller_id, idempotency_key);
  CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id);
  CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id);
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS children INTEGER NOT NULL DEFAULT 0;
`;

/** The cancellation came last: a booking made before it has none, and is not cancelled. */
const CANCELLATION_COLUMNS = `
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancelled_by TEXT;
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancelled_at TEXT;
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refundable INTEGER;
`;

/** The payment came last: a booking made before it has no payment, and is not paid (ADR 32). */
const PAID_COLUMN = `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS paid_at TEXT;`;

/** The hold of the lapse came with the proof of transfer (feature 73): a booking made before it is not held. */
const LAPSE_HELD_COLUMN = `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS lapse_held_by TEXT;`;

/**
 * The arrival came with the arrival-held payout: how a booking was paid (card or direct), when its arrival instructions fell due,
 * and how and when its arrival was settled. A booking paid before it has no method (null): its arrival is never presumed.
 */
const ARRIVAL_COLUMNS = `
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS paid_by TEXT;
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS arrival_instructions_due_at TEXT;
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS arrival_how TEXT;
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS arrival_at TEXT;
  CREATE INDEX IF NOT EXISTS bookings_arriving ON bookings (status, check_in);
`;

/** The reminder of a payment close to its deadline (the payment-deadline storm): a booking made before it was never reminded. */
const PAYMENT_REMINDED_COLUMN = `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_reminded_at TEXT;`;

/** The sweep looks for the requests still waiting, by when they expire: an index on the two. */
const WAITING_INDEX = `CREATE INDEX IF NOT EXISTS bookings_waiting ON bookings (status, expires_at);`;

/** The deadline came last: a booking made before it has none, and never lapses (ADR 34). */
const DUE_BY_COLUMN = `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS due_by TEXT;`;

/** The terms came with request 98: a booking made before any were published, or before them, keeps none (null). */
const TERMS_COLUMN = `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS terms_version TEXT;`;

/** The lapse sweep looks for the confirmed bookings past their deadline: an index on the status and the deadline. */
const DUE_INDEX = `CREATE INDEX IF NOT EXISTS bookings_due ON bookings (status, due_by);`;

/** The suspension of a host looks for the stays to come of the host: an index on the host and the status. */
const HOST_INDEX = `CREATE INDEX IF NOT EXISTS bookings_by_host ON bookings (host_id, status, check_in);`;

/**
 * The city came with the tourist tax (ADR 42): a booking made before it has none, and its tax is counted for no city. Nothing
 * else is known of its city, so none is guessed.
 */
const CITY_COLUMN = `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS city TEXT;`;

/** The currency came with request 87 (ADR 86): every booking made before it is in euros. */
const CURRENCY_COLUMN = `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';`;

/**
 * The price of each night came with the nights of the stay (request 44): a booking made before it has none, and its nights read as
 * none, because the seasons it was priced by are not kept. Nothing is guessed for it. Declared before the conditions backfill, which
 * copies it.
 */
const NIGHTLY_PRICES_COLUMN = `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS nightly_prices_json TEXT NOT NULL DEFAULT '[]';`;

/**
 * Free stays came after (the free-hosting storm): the introduction the traveller sent, none before, and whether the stay owes
 * nothing, written from its lines, so that the sweeps read a free stay as settled without reading every booking's lines.
 */
const FREE_STAY_COLUMNS = `
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS introduction TEXT;
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS owes_nothing BOOLEAN NOT NULL DEFAULT FALSE;
  -- The event a venue was asked for (the event-venues storm): its type, the people, the sleepers and the deposit; null at a home.
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS event_json TEXT;
`;

/**
 * Sources came after (the direct-channel storm): where a booking came from, for its host's figures; a booking made before reads as
 * a link's.
 */
const SOURCE_COLUMN = `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'link';`;

/**
 * Every change of a booking's state, with the account that made it (null for nobody) and when, in the order it happened
 * (`seq`). Written with the booking, in the same transaction. A read model of the booking's own facts (ADR 10).
 */
export const HISTORY_SCHEMA = `
  CREATE TABLE IF NOT EXISTS booking_history (
    booking_id TEXT NOT NULL,
    status TEXT NOT NULL,
    by_account TEXT,
    at TEXT NOT NULL,
    seq BIGSERIAL
  );
  CREATE INDEX IF NOT EXISTS booking_history_by_booking ON booking_history (booking_id);
`;

/**
 * The history came after the bookings: each booking made before it gets one entry, the state it was in, with the account
 * the store knew acted (the traveller who requested, the host who declined, the one who cancelled) and the time it knew
 * (when it expired, when it was cancelled, otherwise when it was made). A confirmed booking's acting account is not known
 * and is null. It gives an entry only to a booking that has none, so it adds nothing once every booking has its history.
 */
const HISTORY_BACKFILL = `
  INSERT INTO booking_history (booking_id, status, by_account, at)
  SELECT
    b.id,
    b.status,
    CASE
      WHEN b.status = 'requested' THEN b.traveller_id
      WHEN b.status = 'declined' THEN b.host_id
      WHEN b.status = 'cancelled' THEN CASE WHEN b.cancelled_by = 'host' THEN b.host_id ELSE b.traveller_id END
      ELSE NULL
    END,
    CASE
      WHEN b.status = 'expired' AND b.expires_at IS NOT NULL THEN b.expires_at
      WHEN b.status = 'cancelled' AND b.cancelled_at IS NOT NULL THEN b.cancelled_at
      ELSE b.made_at
    END
  FROM bookings b
  WHERE NOT EXISTS (SELECT 1 FROM booking_history h WHERE h.booking_id = b.id)
  ORDER BY b.seq ASC;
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
  ALTER TABLE booking_conditions ADD COLUMN IF NOT EXISTS nightly_prices_json TEXT NOT NULL DEFAULT '[]';
`;

/**
 * The conditions came after the bookings: each booking made before them gets one version, the conditions it stands on
 * now, from when it was last changed (the last `changed` step of its history, by the traveller who changed it), or, for a
 * booking never changed, from when it was made, by its traveller. A booking changed before this feature has no version
 * from before that change: the store kept the new dates only, not the old ones (ADR 28). It gives a version only to a
 * booking that has none, so it adds nothing once every booking has its versions.
 */
const CONDITIONS_BACKFILL = `
  INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, cancellation_policy, house_rules_json, lines_json, nightly_prices_json)
  SELECT
    b.id,
    1,
    COALESCE((SELECT h.at FROM booking_history h WHERE h.booking_id = b.id AND h.status = 'changed' ORDER BY h.seq DESC LIMIT 1), b.made_at),
    COALESCE((SELECT h.by_account FROM booking_history h WHERE h.booking_id = b.id AND h.status = 'changed' ORDER BY h.seq DESC LIMIT 1), b.traveller_id),
    b.check_in,
    b.check_out,
    b.guests,
    b.cancellation_policy,
    b.house_rules_json,
    b.lines_json,
    b.nightly_prices_json
  FROM bookings b
  WHERE NOT EXISTS (SELECT 1 FROM booking_conditions c WHERE c.booking_id = b.id)
  ORDER BY b.seq ASC;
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
  nightly_prices_json: string;
};

/** The versions of one booking's conditions as stored, oldest first. Shared by the repository and the queries. */
export async function conditionsOf(
  database: PostgresDatabase,
  bookingId: string,
): Promise<ConditionsVersionSnapshot[]> {
  const rows = await database.all<ConditionsRow>(
    'SELECT * FROM booking_conditions WHERE booking_id = ? ORDER BY version ASC',
    bookingId,
  );
  return rows.map(row => ({
    version: row.version,
    since: row.since,
    by: row.by_account,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    nightlyPrices: JSON.parse(row.nightly_prices_json) as QuoteNight[],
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
  children: number;
  cancellation_policy: string;
  house_rules_json: string;
  lines_json: string;
  nightly_prices_json: string;
  idempotency_key: string | null;
  made_at: string;
  status: BookingStatus;
  expires_at: string | null;
  cancelled_by: 'traveller' | 'host' | 'platform' | null;
  cancelled_at: string | null;
  refundable: number | null;
  paid_at: string | null;
  lapse_held_by: string | null;
  paid_by: PaidBy | null;
  arrival_instructions_due_at: string | null;
  payment_reminded_at?: string | null;
  arrival_how: 'confirmed' | 'presumed' | null;
  arrival_at: string | null;
  due_by: string | null;
  terms_version: string | null;
  city: string | null;
  currency: string;
  introduction: string | null;
  event_json: string | null;
  owes_nothing: boolean;
  source: string;
  version: number;
  seq: number;
};

/**
 * The bookings in the database. A booking is written when it is made, at version 0 and stored at 1; each decision after
 * that is stored at the version it was read at plus one, and only if the row is still at that version. A key the
 * traveller already booked with is a conflict, re-decided from a fresh read as the booking that key made.
 */
export class PostgresBookings implements IBookingRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare(
      'booking',
      [
        BOOKINGS_SCHEMA,
        CANCELLATION_COLUMNS,
        PAID_COLUMN,
        LAPSE_HELD_COLUMN,
        ARRIVAL_COLUMNS,
        DUE_BY_COLUMN,
        TERMS_COLUMN,
        CITY_COLUMN,
        CURRENCY_COLUMN,
        NIGHTLY_PRICES_COLUMN,
        FREE_STAY_COLUMNS,
        SOURCE_COLUMN,
        PAYMENT_REMINDED_COLUMN,
        WAITING_INDEX,
        DUE_INDEX,
        HOST_INDEX,
        HISTORY_SCHEMA,
        CONDITIONS_SCHEMA,
      ].join('\n'),
    );
    database.migration('2026-12-07-booking-history-backfill', 'booking', HISTORY_BACKFILL);
    database.migration('2026-12-07-booking-conditions-backfill', 'booking', CONDITIONS_BACKFILL);
  }

  async findById(id: string): Promise<Booking | null> {
    const row = await this.database.get<BookingRow>('SELECT * FROM bookings WHERE id = ?', id);
    return row ? this.#booking(row) : null;
  }

  async findByTravellerAndKey(travellerId: string, key: string): Promise<Booking | null> {
    const row = await this.database.get<BookingRow>(
      'SELECT * FROM bookings WHERE traveller_id = ? AND idempotency_key = ?',
      travellerId,
      key,
    );
    return row ? this.#booking(row) : null;
  }

  async findRequestsPastTime(at: Date, limit: number): Promise<Booking[]> {
    const rows = await this.database.all<BookingRow>(
      `SELECT * FROM bookings
        WHERE status = 'requested' AND expires_at <= ?
        ORDER BY expires_at COLLATE "C" ASC, seq ASC
        LIMIT ?`,
      at.toISOString(),
      limit,
    );
    return this.#bookings(rows);
  }

  async findUnpaidPastDue(at: Date, limit: number): Promise<Booking[]> {
    const rows = await this.database.all<BookingRow>(
      `SELECT * FROM bookings
        WHERE status = 'confirmed' AND paid_at IS NULL AND NOT owes_nothing AND lapse_held_by IS NULL AND due_by IS NOT NULL AND due_by <= ?
        ORDER BY due_by COLLATE "C" ASC, seq ASC
        LIMIT ?`,
      at.toISOString(),
      limit,
    );
    return this.#bookings(rows);
  }

  async findPaymentsToRemind(after: Date, until: Date, limit: number): Promise<Booking[]> {
    const rows = await this.database.all<BookingRow>(
      `SELECT * FROM bookings
        WHERE status = 'confirmed' AND paid_at IS NULL AND NOT owes_nothing AND lapse_held_by IS NULL AND payment_reminded_at IS NULL
          AND due_by IS NOT NULL AND due_by > ? AND due_by <= ?
        ORDER BY due_by COLLATE "C" ASC, seq ASC
        LIMIT ?`,
      after.toISOString(),
      until.toISOString(),
      limit,
    );
    return this.#bookings(rows);
  }

  async findArrivalInstructionsToDue(from: string, to: string, limit: number): Promise<Booking[]> {
    const rows = await this.database.all<BookingRow>(
      `SELECT * FROM bookings
        WHERE status = 'confirmed' AND (paid_at IS NOT NULL OR owes_nothing) AND arrival_instructions_due_at IS NULL
          AND check_in >= ? AND check_in <= ?
        ORDER BY check_in COLLATE "C" ASC, seq ASC
        LIMIT ?`,
      from,
      to,
      limit,
    );
    return this.#bookings(rows);
  }

  async findArrivalsToPresume(from: string, to: string, limit: number): Promise<Booking[]> {
    const rows = await this.database.all<BookingRow>(
      `SELECT * FROM bookings
        WHERE status = 'confirmed' AND paid_by = 'card' AND arrival_how IS NULL AND check_in >= ? AND check_in <= ?
        ORDER BY check_in COLLATE "C" ASC, seq ASC
        LIMIT ?`,
      from,
      to,
      limit,
    );
    return this.#bookings(rows);
  }

  async findConfirmedStaysToComeOf(hostId: string, after: string): Promise<Booking[]> {
    const rows = await this.database.all<BookingRow>(
      `SELECT * FROM bookings
        WHERE host_id = ? AND status = 'confirmed' AND check_in > ?
        ORDER BY check_in COLLATE "C" ASC, seq ASC`,
      hostId,
      after,
    );
    return this.#bookings(rows);
  }

  async save(booking: Booking): Promise<IResult<undefined>> {
    const s = booking.toSnapshot();
    const conflict = (message: string) =>
      Result.fail(new ConcurrencyConflictException('Booking', message, { id: s.id }));

    if (booking.version === 0) {
      try {
        await this.database.run(
          'INSERT INTO bookings (id, listing_id, traveller_id, host_id, city, currency, check_in, check_out, guests, children, cancellation_policy, house_rules_json, lines_json, nightly_prices_json, idempotency_key, made_at, status, expires_at, due_by, terms_version, introduction, owes_nothing, source, event_json, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
          s.id,
          s.listingId,
          s.travellerId,
          s.hostId,
          s.city,
          s.currency,
          s.checkIn,
          s.checkOut,
          s.guests,
          s.children,
          s.cancellationPolicy,
          JSON.stringify(s.houseRules),
          JSON.stringify(s.lines),
          JSON.stringify(s.nightlyPrices),
          s.idempotencyKey,
          s.madeAt,
          s.status,
          s.expiresAt,
          s.dueBy,
          s.termsVersion,
          s.introduction ?? null,
          booking.owesNothing,
          booking.source,
          s.event ? JSON.stringify(s.event) : null,
        );
      } catch (error) {
        // A unique violation: the traveller's key, or the id, already stored (PostgreSQL error 23505).
        if ((error as { code?: string }).code === '23505') {
          return conflict('The traveller already booked with this key');
        }
        throw error;
      }
      await this.#writeChanges(s.id, booking.changes());
      await this.#writeConditions(s.id, booking.newConditions());
      return Result.ok();
    }

    const changes = await this.database.run(
      `UPDATE bookings
          SET status = ?, expires_at = ?, cancelled_by = ?, cancelled_at = ?, refundable = ?, paid_at = ?, lapse_held_by = ?,
              paid_by = ?, arrival_instructions_due_at = ?, payment_reminded_at = ?, arrival_how = ?, arrival_at = ?, due_by = ?, check_in = ?, check_out = ?, lines_json = ?, nightly_prices_json = ?, owes_nothing = ?, version = ?
        WHERE id = ? AND version = ?`,
      s.status,
      s.expiresAt,
      s.cancellation?.by ?? null,
      s.cancellation?.at ?? null,
      s.cancellation?.refundable ?? null,
      s.paidAt,
      s.lapseHeldBy,
      s.paidBy,
      s.arrivalInstructionsDueAt,
      s.paymentRemindedAt ?? null,
      s.arrival?.how ?? null,
      s.arrival?.at ?? null,
      s.dueBy,
      s.checkIn,
      s.checkOut,
      JSON.stringify(s.lines),
      JSON.stringify(s.nightlyPrices),
      booking.owesNothing,
      booking.version + 1,
      s.id,
      booking.version,
    );
    if (changes === 0) return conflict('The booking changed since it was read');
    await this.#writeChanges(s.id, booking.changes());
    await this.#writeConditions(s.id, booking.newConditions());
    return Result.ok();
  }

  async #booking(row: BookingRow): Promise<Booking> {
    return Booking.fromSnapshot(toSnapshot(row, await conditionsOf(this.database, row.id)));
  }

  async #bookings(rows: BookingRow[]): Promise<Booking[]> {
    const bookings: Booking[] = [];
    for (const row of rows) bookings.push(await this.#booking(row));
    return bookings;
  }

  async #writeChanges(bookingId: string, changes: BookingChange[]): Promise<void> {
    for (const change of changes) {
      await this.database.run(
        'INSERT INTO booking_history (booking_id, status, by_account, at) VALUES (?, ?, ?, ?)',
        bookingId,
        change.status,
        change.by,
        change.at,
      );
    }
  }

  /** The versions begun since the booking was read or made: stored once each, never changed after. */
  async #writeConditions(bookingId: string, versions: ConditionsVersionSnapshot[]): Promise<void> {
    for (const v of versions) {
      await this.database.run(
        `INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, cancellation_policy, house_rules_json, lines_json, nightly_prices_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        JSON.stringify(v.nightlyPrices),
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
    currency: row.currency,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    children: row.children,
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules_json) as HouseRules,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    nightlyPrices: JSON.parse(row.nightly_prices_json) as QuoteNight[],
    idempotencyKey: row.idempotency_key,
    madeAt: row.made_at,
    status: row.status,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    lapseHeldBy: row.lapse_held_by ?? null,
    paidBy: row.paid_by ?? null,
    arrivalInstructionsDueAt: row.arrival_instructions_due_at ?? null,
    paymentRemindedAt: row.payment_reminded_at ?? null,
    arrival: row.arrival_how && row.arrival_at ? { how: row.arrival_how, at: row.arrival_at } : null,
    dueBy: row.due_by,
    termsVersion: row.terms_version,
    cancellation:
      row.cancelled_by === null || row.cancelled_at === null || row.refundable === null
        ? null
        : { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable },
    conditions,
    introduction: row.introduction ?? null,
    source: (row.source ?? 'link') as BookingSourceName,
    event: row.event_json ? (JSON.parse(row.event_json) as BookedEvent) : null,
    version: row.version,
  };
}
