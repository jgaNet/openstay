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
];

/**
 * Opens (creating if needed) the SQLite database at `path` and brings its schema up to date.
 * Every write is committed durably before it returns, so an abrupt stop loses nothing answered.
 */
export function openDatabase(path: string): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(
    'PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;',
  );
  db.function('city_key', { deterministic: true }, (city: unknown) => cityKey(String(city)));
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = version; i < migrations.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(migrations[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return db;
}
