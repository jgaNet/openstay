import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Database = DatabaseSync;

/** A city as search compares it: whatever its case, spacing at either end or Unicode form. */
export const cityKey = (city: string) => city.trim().normalize('NFKC').toUpperCase().toLowerCase();

/** Schema changes, applied in order, once each. Append; never edit one already released. */
const migrations: string[] = [
  `CREATE TABLE accounts (
     id TEXT PRIMARY KEY,
     email TEXT NOT NULL,
     email_key TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     roles TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     account_id TEXT NOT NULL REFERENCES accounts(id),
     created_at TEXT NOT NULL
   );`,
  `CREATE TABLE listings (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     id TEXT NOT NULL UNIQUE,
     host_id TEXT NOT NULL REFERENCES accounts(id),
     title TEXT NOT NULL,
     city TEXT NOT NULL,
     capacity INTEGER NOT NULL,
     nightly_price INTEGER NOT NULL,
     cleaning_fee INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     status TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX listings_by_host ON listings (host_id, seq);`,
  `ALTER TABLE listings ADD COLUMN city_key TEXT NOT NULL DEFAULT '';
   UPDATE listings SET city_key = city_key(city);
   ALTER TABLE listings ADD COLUMN published_seq INTEGER;
   UPDATE listings SET published_seq = seq WHERE status <> 'draft';
   CREATE UNIQUE INDEX listings_by_publication ON listings (published_seq);
   CREATE INDEX listings_by_city ON listings (city_key, status, nightly_price);`,
  `ALTER TABLE listings ADD COLUMN min_nights INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE listings ADD COLUMN max_nights INTEGER NOT NULL DEFAULT 365;
   CREATE TABLE blocked_nights (
     listing_id TEXT NOT NULL REFERENCES listings(id),
     night TEXT NOT NULL,
     PRIMARY KEY (listing_id, night)
   ) WITHOUT ROWID;`,
  `ALTER TABLE listings ADD COLUMN tourist_tax INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE quotes (
     id TEXT PRIMARY KEY,
     traveller_id TEXT NOT NULL REFERENCES accounts(id),
     listing_id TEXT NOT NULL REFERENCES listings(id),
     check_in TEXT NOT NULL,
     check_out TEXT NOT NULL,
     guests INTEGER NOT NULL,
     nights INTEGER NOT NULL,
     lines TEXT NOT NULL,
     total INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     valid_until TEXT NOT NULL,
     created_at TEXT NOT NULL
   );`,
  `CREATE TABLE bookings (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     id TEXT NOT NULL UNIQUE,
     quote_id TEXT NOT NULL REFERENCES quotes(id),
     traveller_id TEXT NOT NULL REFERENCES accounts(id),
     listing_id TEXT NOT NULL REFERENCES listings(id),
     host_id TEXT NOT NULL REFERENCES accounts(id),
     check_in TEXT NOT NULL,
     check_out TEXT NOT NULL,
     guests INTEGER NOT NULL,
     lines TEXT NOT NULL,
     total INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     status TEXT NOT NULL,
     idempotency_key TEXT,
     created_at TEXT NOT NULL
   );
   CREATE UNIQUE INDEX bookings_by_idempotency_key ON bookings (traveller_id, idempotency_key);
   CREATE INDEX bookings_by_traveller ON bookings (traveller_id, seq);
   CREATE INDEX bookings_by_listing ON bookings (listing_id, seq);
   CREATE TABLE booked_nights (
     listing_id TEXT NOT NULL REFERENCES listings(id),
     night TEXT NOT NULL,
     booking_id TEXT NOT NULL REFERENCES bookings(id),
     PRIMARY KEY (listing_id, night)
   ) WITHOUT ROWID;`,
  `ALTER TABLE listings ADD COLUMN booking_mode TEXT NOT NULL DEFAULT 'instant';
   ALTER TABLE bookings ADD COLUMN expires_at TEXT;
   ALTER TABLE booked_nights ADD COLUMN held_until TEXT;`,
  `ALTER TABLE bookings ADD COLUMN cancelled_by TEXT;
   ALTER TABLE bookings ADD COLUMN cancelled_at TEXT;
   ALTER TABLE bookings ADD COLUMN refundable INTEGER;`,
  // A booking's history. Bookings made before it have one entry: the state they were in, by whom it can be told.
  `CREATE TABLE booking_events (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     booking_id TEXT NOT NULL REFERENCES bookings(id),
     status TEXT NOT NULL,
     by_account_id TEXT REFERENCES accounts(id),
     at TEXT NOT NULL
   );
   CREATE INDEX booking_events_by_booking ON booking_events (booking_id, seq);
   INSERT INTO booking_events (booking_id, status, by_account_id, at)
     SELECT id, status,
       CASE status
         WHEN 'requested' THEN traveller_id
         WHEN 'declined' THEN host_id
         WHEN 'cancelled' THEN CASE cancelled_by WHEN 'traveller' THEN traveller_id WHEN 'host' THEN host_id END
       END,
       CASE WHEN status = 'cancelled' AND cancelled_at IS NOT NULL THEN cancelled_at ELSE created_at END
     FROM bookings ORDER BY seq;`,
  // Notices to hosts, kept with the booking they tell of until the notification service accepts them.
  `CREATE TABLE notices (
     id TEXT PRIMARY KEY,
     booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
     kind TEXT NOT NULL,
     host_id TEXT NOT NULL REFERENCES accounts(id),
     created_at TEXT NOT NULL,
     accepted_at TEXT,
     attempts INTEGER NOT NULL DEFAULT 0,
     next_attempt_at INTEGER NOT NULL
   );
   CREATE INDEX notices_due ON notices (next_attempt_at) WHERE accepted_at IS NULL;`,
];

/** Now, in SQL, as `Date.toISOString()` writes it, so it compares with the times kept as text. */
export const SQL_NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

/**
 * Opens (creating if needed) the SQLite database at `path` and brings its schema up to date.
 * Every write is committed durably before it returns, so an abrupt stop loses nothing answered.
 */
export function openDatabase(path: string): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // Wait for other connections, such as other servers starting on the same file, before anything else.
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
  db.function('city_key', { deterministic: true }, (city: unknown) => cityKey(String(city)));
  // Each migration is applied under the write lock, after reading the version again, so servers
  // starting together on a fresh file apply each one once.
  for (;;) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
      if (version >= migrations.length) {
        db.exec('COMMIT');
        break;
      }
      db.exec(migrations[version]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return db;
}
