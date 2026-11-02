import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';

export type Row = Record<string, unknown>;
export type Param = string | number | null;

/**
 * The store, as the application sees it: statements, and transactions in which every statement of the
 * work runs (found through the async context, so that the work need not pass its connection around).
 */
export interface Database {
  rows(sql: string, params: Param[]): Promise<Row[]>;
  run(sql: string, params: Param[]): Promise<number>;
  transaction<T>(work: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const schema = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  email_key TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  roles TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL,
  title TEXT NOT NULL,
  city TEXT NOT NULL,
  city_key TEXT NOT NULL,
  capacity INTEGER NOT NULL,
  nightly_price INTEGER NOT NULL,
  cleaning_fee INTEGER NOT NULL,
  cancellation_policy TEXT NOT NULL,
  status TEXT NOT NULL,
  min_nights INTEGER NOT NULL DEFAULT 1,
  max_nights INTEGER NOT NULL DEFAULT 365,
  tourist_tax INTEGER NOT NULL DEFAULT 0,
  booking_mode TEXT NOT NULL DEFAULT 'instant',
  created_at INTEGER NOT NULL,
  first_published_at INTEGER
);
CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id);
CREATE INDEX IF NOT EXISTS listings_by_city ON listings (city_key, status);
CREATE TABLE IF NOT EXISTS blocked_nights (
  listing_id TEXT NOT NULL,
  night TEXT NOT NULL,
  PRIMARY KEY (listing_id, night)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  traveller_id TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  guests INTEGER NOT NULL,
  nights INTEGER NOT NULL,
  lines TEXT NOT NULL,
  total INTEGER NOT NULL,
  cancellation_policy TEXT NOT NULL,
  valid_until INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL,
  traveller_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  quote_id TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  guests INTEGER NOT NULL,
  lines TEXT NOT NULL,
  total INTEGER NOT NULL,
  cancellation_policy TEXT NOT NULL,
  status TEXT NOT NULL,
  expires_at INTEGER,
  idempotency_key TEXT,
  created_at INTEGER NOT NULL,
  cancelled_by TEXT,
  cancelled_at INTEGER,
  refundable INTEGER,
  UNIQUE (traveller_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id, check_in);
CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id);
CREATE TABLE IF NOT EXISTS booking_history (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL,
  status TEXT NOT NULL,
  by_account TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS history_by_booking ON booking_history (booking_id);
CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE,
  host_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  accepted_at INTEGER
);
CREATE INDEX IF NOT EXISTS notices_due ON notices (accepted_at, next_attempt_at);
CREATE TABLE IF NOT EXISTS favourites (
  account_id TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  saved_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, listing_id)
);
CREATE TABLE IF NOT EXISTS seasonal_prices (
  listing_id TEXT NOT NULL,
  night TEXT NOT NULL,
  nightly_price INTEGER NOT NULL,
  PRIMARY KEY (listing_id, night)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS holds (
  id TEXT PRIMARY KEY,
  traveller_id TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  guests INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ended_at INTEGER,
  ended_how TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS holds_by_listing ON holds (listing_id, check_in);
CREATE INDEX IF NOT EXISTS holds_by_traveller ON holds (traveller_id);
CREATE TABLE IF NOT EXISTS booking_conditions (
  booking_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  since INTEGER NOT NULL,
  by_account TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  guests INTEGER NOT NULL,
  lines TEXT NOT NULL,
  total INTEGER NOT NULL,
  cancellation_policy TEXT NOT NULL,
  house_rules TEXT,
  PRIMARY KEY (booking_id, version)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS organisations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS organisations_by_owner ON organisations (owner_id);
CREATE TABLE IF NOT EXISTS organisation_members (
  organisation_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  role TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (organisation_id, account_id)
);
CREATE INDEX IF NOT EXISTS members_by_account ON organisation_members (account_id);
CREATE TABLE IF NOT EXISTS payout_accounts (
  host_id TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  provider_id TEXT UNIQUE,
  onboarding_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  status_since INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL,
  pay_url TEXT,
  action_url TEXT,
  fee INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_by_booking ON payments (booking_id);
CREATE TABLE IF NOT EXISTS refunds (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  amount INTEGER NOT NULL,
  reason TEXT,
  by_account TEXT,
  payment_id TEXT,
  status TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 0,
  provider_id TEXT,
  created_at INTEGER NOT NULL,
  refunded_at INTEGER
);
CREATE INDEX IF NOT EXISTS refunds_by_booking ON refunds (booking_id);
CREATE INDEX IF NOT EXISTS refunds_by_status ON refunds (status);
CREATE TABLE IF NOT EXISTS refund_attempts (
  provider_id TEXT PRIMARY KEY,
  refund_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payouts (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL,
  account TEXT NOT NULL,
  amount INTEGER NOT NULL,
  reference TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_id TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  settled_at INTEGER
);
CREATE INDEX IF NOT EXISTS payouts_by_host ON payouts (host_id, created_at);
CREATE TABLE IF NOT EXISTS payout_items (
  payout_id TEXT NOT NULL,
  booking_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  PRIMARY KEY (payout_id, booking_id)
);
CREATE INDEX IF NOT EXISTS payout_items_by_booking ON payout_items (booking_id);
CREATE TABLE IF NOT EXISTS ledger (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  reference TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ledger_by_host ON ledger (host_id, at);
CREATE INDEX IF NOT EXISTS ledger_by_time ON ledger (at);
CREATE TABLE IF NOT EXISTS disputes (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS disputes_by_booking ON disputes (booking_id);
CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  received_at INTEGER NOT NULL
);
`;

/**
 * Columns added by later requests, with the value every row had before (so a file written by an
 * earlier version reads as it did then): added when a file lacks them.
 */
const columns: [table: string, column: string, definition: string][] = [
  // request 11: amenities (a bit per amenity) and house rules
  ['listings', 'amenities', 'INTEGER NOT NULL DEFAULT 0'],
  ['listings', 'pets', 'INTEGER NOT NULL DEFAULT 0'],
  ['listings', 'smoking', 'INTEGER NOT NULL DEFAULT 0'],
  ['listings', 'events', 'INTEGER NOT NULL DEFAULT 0'],
  ['listings', 'check_in_from', "TEXT NOT NULL DEFAULT '15:00'"],
  ['listings', 'check_out_before', "TEXT NOT NULL DEFAULT '11:00'"],
  ['quotes', 'house_rules', 'TEXT'],
  ['bookings', 'house_rules', 'TEXT'],
  // request 14: a location
  ['listings', 'latitude', 'REAL'],
  ['listings', 'longitude', 'REAL'],
  // request 16: discounts for longer stays
  ['listings', 'weekly_percent', 'INTEGER NOT NULL DEFAULT 0'],
  ['listings', 'monthly_percent', 'INTEGER NOT NULL DEFAULT 0'],
  // request 17: the booking window
  ['listings', 'min_notice_days', 'INTEGER NOT NULL DEFAULT 0'],
  ['listings', 'max_advance_days', 'INTEGER NOT NULL DEFAULT 365'],
  // request 18: arrival and departure days, a bit per day from Monday (127: every day)
  ['listings', 'check_in_days', 'INTEGER NOT NULL DEFAULT 127'],
  ['listings', 'check_out_days', 'INTEGER NOT NULL DEFAULT 127'],
  // request 23: the organisation a listing belongs to
  ['listings', 'organisation_id', 'TEXT'],
  // request 27: what a booking owes, by when (request 30), and the payment that paid it
  ['bookings', 'due_by', 'INTEGER'],
  ['bookings', 'payment_id', 'TEXT'],
  ['bookings', 'paid_amount', 'INTEGER'],
  ['bookings', 'fee', 'INTEGER NOT NULL DEFAULT 0'],
  ['bookings', 'paid_at', 'INTEGER'],
  // request 31: what was refunded of its payment; request 36: a payment the host declared
  ['bookings', 'refunded', 'INTEGER NOT NULL DEFAULT 0'],
  ['bookings', 'declared', 'INTEGER NOT NULL DEFAULT 0'],
];

function migrate(db: DatabaseSync) {
  for (const [table, column, definition] of columns) {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all() as Row[];
    if (!existing.some(each => each.name === column))
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
  // Request 25: a booking made before its conditions were kept has its own as a first version, brought
  // by its traveller when it was made. Changes of dates came with the same version as the conditions,
  // so such a booking still reads as it was made.
  db.exec(`INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, lines,
      total, cancellation_policy, house_rules)
    SELECT b.id, 1, b.created_at, b.traveller_id, b.check_in, b.check_out, b.guests, b.lines, b.total,
      b.cancellation_policy, b.house_rules FROM bookings b
    WHERE NOT EXISTS (SELECT 1 FROM booking_conditions c WHERE c.booking_id = b.id)`);
}

/**
 * A SQLite file: WAL, a busy timeout so that several servers share it. Its one connection runs one
 * thing at a time: a transaction (`BEGIN IMMEDIATE`, so that two writers, in this process or another on
 * the same file, never decide on the same state) or a statement outside one waits for the one before.
 */
class Sqlite implements Database {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly inside = new AsyncLocalStorage<true>();

  constructor(private readonly db: DatabaseSync) {}

  private exclusive<T>(work: () => T | Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private now<T>(work: () => T): Promise<T> {
    return this.inside.getStore() ? Promise.resolve().then(work) : this.exclusive(work);
  }

  rows(sql: string, params: Param[]) {
    return this.now(() => this.db.prepare(sql).all(...params) as Row[]);
  }

  run(sql: string, params: Param[]) {
    return this.now(() => Number(this.db.prepare(sql).run(...params).changes));
  }

  transaction<T>(work: () => Promise<T>): Promise<T> {
    if (this.inside.getStore()) return work();
    return this.exclusive(() =>
      this.inside.run(true, async () => {
        this.db.exec('BEGIN IMMEDIATE');
        try {
          const result = await work();
          this.db.exec('COMMIT');
          return result;
        } catch (error) {
          this.db.exec('ROLLBACK');
          throw error;
        }
      }),
    );
  }

  async close() {
    await this.queue;
    this.db.close();
  }
}

/** Opens the SQLite file and prepares its schema. */
export async function openDatabase(path: string): Promise<Database> {
  const file = new DatabaseSync(path);
  file.exec('PRAGMA busy_timeout = 15000');
  file.exec('PRAGMA journal_mode = WAL');
  file.exec('PRAGMA synchronous = FULL');
  file.exec('PRAGMA foreign_keys = ON');
  const db = new Sqlite(file);
  await db.transaction(async () => {
    file.exec(schema);
    migrate(file);
  });
  return db;
}

/** Runs `work` in a transaction: every statement it makes is in it, and none of it stays when it throws. */
export const transaction = <T>(db: Database, work: () => Promise<T>) => db.transaction(work);

export const one = async (db: Database, sql: string, ...params: Param[]) =>
  (await db.rows(sql, params))[0] as Row | undefined;

export const all = (db: Database, sql: string, ...params: Param[]) => db.rows(sql, params);

/** Runs a statement that changes rows, and gives how many it changed. */
export const run = (db: Database, sql: string, ...params: Param[]) => db.run(sql, params);
