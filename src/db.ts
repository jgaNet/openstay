import { DatabaseSync } from 'node:sqlite';

export type Database = DatabaseSync;
export type Row = Record<string, unknown>;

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
`;

/** Opens the SQLite file: WAL, a busy timeout so that several servers share it, and the schema. */
export function openDatabase(path: string): Database {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 15000');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = FULL');
  db.exec('PRAGMA foreign_keys = ON');
  transaction(db, () => db.exec(schema));
  return db;
}

/**
 * Runs `work` in a write transaction taken at once (`BEGIN IMMEDIATE`), so that two writers, in this
 * process or another on the same file, never decide on the same state. `work` is synchronous: nothing
 * else in this process runs while it does.
 */
export function transaction<T>(db: Database, work: () => T): T {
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

export const one = (db: Database, sql: string, ...params: (string | number | null)[]) =>
  db.prepare(sql).get(...params) as Row | undefined;

export const all = (db: Database, sql: string, ...params: (string | number | null)[]) =>
  db.prepare(sql).all(...params) as Row[];

export const run = (db: Database, sql: string, ...params: (string | number | null)[]) => db.prepare(sql).run(...params);
