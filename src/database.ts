import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Opens the SQLite database at `path` (`:memory:` for a throwaway one) and makes sure its tables exist. Every write is
 * committed before the request that made it is answered, so a server stopped abruptly loses nothing acknowledged.
 */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  if (path !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  // Compares cities whatever their case, letters outside ASCII included: `fold_case(a) = fold_case(b)`.
  db.function('fold_case', { deterministic: true }, value => String(value).normalize('NFC').toLowerCase());
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      roles TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS listings (
      id TEXT PRIMARY KEY,
      host_id TEXT NOT NULL REFERENCES accounts(id),
      title TEXT NOT NULL,
      city TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      nightly_price INTEGER NOT NULL,
      cleaning_fee INTEGER NOT NULL,
      cancellation_policy TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      published_at TEXT,
      min_nights INTEGER NOT NULL DEFAULT 1,
      max_nights INTEGER NOT NULL DEFAULT 365
    );
    CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id, created_at);
    CREATE TABLE IF NOT EXISTS blocked_nights (
      listing_id TEXT NOT NULL REFERENCES listings(id),
      night TEXT NOT NULL,
      PRIMARY KEY (listing_id, night)
    );
    CREATE TABLE IF NOT EXISTS quotes (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL REFERENCES listings(id),
      requester_id TEXT NOT NULL REFERENCES accounts(id),
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      guests INTEGER NOT NULL,
      nights INTEGER NOT NULL,
      lines TEXT NOT NULL,
      total INTEGER NOT NULL,
      cancellation_policy TEXT NOT NULL,
      created_at TEXT NOT NULL,
      valid_until TEXT NOT NULL
    );
  `);
  // A database made before a listing column existed gets the column. A listing made before `published_at` keeps a
  // null there, read as `created_at`; one made before the stay limits takes the defaults, 1 and 365 nights; one made
  // before the tourist tax has none, 0.
  const listingColumns = new Set(
    (db.prepare('PRAGMA table_info(listings)').all() as unknown as { name: string }[]).map(column => column.name),
  );
  const addedColumns: [name: string, definition: string][] = [
    ['published_at', 'TEXT'],
    ['min_nights', 'INTEGER NOT NULL DEFAULT 1'],
    ['max_nights', 'INTEGER NOT NULL DEFAULT 365'],
    ['tourist_tax', 'INTEGER NOT NULL DEFAULT 0'],
  ];
  for (const [name, definition] of addedColumns) {
    if (!listingColumns.has(name)) {
      db.exec(`ALTER TABLE listings ADD COLUMN ${name} ${definition};`);
    }
  }
  return db;
}
