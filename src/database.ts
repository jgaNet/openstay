import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Each migration brings the schema one version further; `PRAGMA user_version` records how far a
 * file has been brought. A new feature that needs a table appends a migration here.
 */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE accounts (
     id            TEXT PRIMARY KEY,
     email         TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     roles         TEXT NOT NULL,
     created_at    TEXT NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     account_id TEXT NOT NULL REFERENCES accounts (id),
     created_at TEXT NOT NULL
   );`,
  `CREATE TABLE listings (
     id                  TEXT PRIMARY KEY,
     host_id             TEXT NOT NULL REFERENCES accounts (id),
     title               TEXT NOT NULL,
     city                TEXT NOT NULL,
     capacity            INTEGER NOT NULL,
     nightly_price       INTEGER NOT NULL,
     cleaning_fee        INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     status              TEXT NOT NULL CHECK (status IN ('draft', 'published', 'suspended', 'archived')),
     created_at          TEXT NOT NULL
   );
   CREATE INDEX listings_by_host ON listings (host_id, created_at);`,
  `ALTER TABLE listings ADD COLUMN published_at TEXT;
   -- Listings published before this migration are dated by when they were created: nothing better is kept.
   UPDATE listings SET published_at = created_at WHERE status = 'published';`,
  `ALTER TABLE listings ADD COLUMN min_nights INTEGER NOT NULL DEFAULT 1 CHECK (min_nights BETWEEN 1 AND 365);
   ALTER TABLE listings ADD COLUMN max_nights INTEGER NOT NULL DEFAULT 365 CHECK (max_nights BETWEEN 1 AND 365);
   -- A night is in this table while its host has blocked it. Each listing has a night at most once.
   CREATE TABLE blocked_nights (
     listing_id TEXT NOT NULL REFERENCES listings (id),
     night      TEXT NOT NULL,
     PRIMARY KEY (listing_id, night)
   );`,
  `-- The city's tourist tax per guest and per night, in cents. 0 until the host declares one.
   ALTER TABLE listings ADD COLUMN tourist_tax INTEGER NOT NULL DEFAULT 0 CHECK (tourist_tax >= 0);`,
  `-- A quote is kept as it was given: its lines, total and policy are written once and never changed.
   -- \`lines_json\` holds the lines in order, as { label, for, amount }.
   CREATE TABLE quotes (
     id                  TEXT PRIMARY KEY,
     listing_id          TEXT NOT NULL REFERENCES listings (id),
     viewer_id           TEXT NOT NULL REFERENCES accounts (id),
     check_in            TEXT NOT NULL,
     check_out           TEXT NOT NULL,
     guests              INTEGER NOT NULL,
     nights              INTEGER NOT NULL,
     lines_json          TEXT NOT NULL,
     total               INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     valid_until         TEXT NOT NULL,
     created_at          TEXT NOT NULL
   );`,
];

/**
 * Opens (creating it and its folder if needed) the SQLite file at `path`, and brings its schema up
 * to date. Writes are committed as they happen, so a server stopped abruptly keeps what it answered.
 */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const database = new DatabaseSync(path);
  database.exec('PRAGMA journal_mode = WAL;');
  database.exec('PRAGMA foreign_keys = ON;');

  const { user_version: version } = database.prepare('PRAGMA user_version').get() as { user_version: number };
  MIGRATIONS.forEach((migration, index) => {
    if (index < version) {
      return;
    }
    database.exec('BEGIN;');
    try {
      database.exec(migration);
      database.exec(`PRAGMA user_version = ${index + 1};`);
      database.exec('COMMIT;');
    } catch (error) {
      database.exec('ROLLBACK;');
      throw error;
    }
  });
  return database;
}
