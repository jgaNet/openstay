import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './database';

describe('the database', () => {
  let directory: string;
  let path: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'openstay-database-'));
    path = join(directory, 'openstay.db');
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('gives a listings table made before publication times existed the column, and keeps its rows', () => {
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE listings (
        id TEXT PRIMARY KEY, host_id TEXT NOT NULL, title TEXT NOT NULL, city TEXT NOT NULL,
        capacity INTEGER NOT NULL, nightly_price INTEGER NOT NULL, cleaning_fee INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL
      );
      INSERT INTO listings VALUES ('old', 'host', 'Old place', 'Lisbon', 2, 12000, 0, 'flexible', 'published', '2026-01-01T00:00:00.000Z');
    `);
    old.close();

    const db = openDatabase(path);
    const columns = (db.prepare('PRAGMA table_info(listings)').all() as unknown as { name: string }[]).map(
      column => column.name,
    );
    expect(columns).toContain('published_at');
    expect(db.prepare("SELECT title, published_at FROM listings WHERE id = 'old'").get()).toEqual({
      title: 'Old place',
      published_at: null,
    });
    db.close();

    openDatabase(path).close();
  });

  it('gives a listing made before the stay limits existed the defaults, 1 and 365 nights, and a table for blocked nights', () => {
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE listings (
        id TEXT PRIMARY KEY, host_id TEXT NOT NULL, title TEXT NOT NULL, city TEXT NOT NULL,
        capacity INTEGER NOT NULL, nightly_price INTEGER NOT NULL, cleaning_fee INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, published_at TEXT
      );
      INSERT INTO listings VALUES ('old', 'host', 'Old place', 'Lisbon', 2, 12000, 0, 'flexible', 'published', '2026-01-01T00:00:00.000Z', NULL);
    `);
    old.close();

    const db = openDatabase(path);
    expect(db.prepare("SELECT min_nights, max_nights FROM listings WHERE id = 'old'").get()).toEqual({
      min_nights: 1,
      max_nights: 365,
    });
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'blocked_nights'").all(),
    ).toHaveLength(1);
    db.close();
  });

  it('gives a listing made before the booking mode existed the instant mode, and a booking made before requests no expiry', () => {
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE listings (
        id TEXT PRIMARY KEY, host_id TEXT NOT NULL, title TEXT NOT NULL, city TEXT NOT NULL,
        capacity INTEGER NOT NULL, nightly_price INTEGER NOT NULL, cleaning_fee INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, published_at TEXT,
        min_nights INTEGER NOT NULL DEFAULT 1, max_nights INTEGER NOT NULL DEFAULT 365,
        tourist_tax INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO listings VALUES ('old', 'host', 'Old place', 'Lisbon', 2, 12000, 0, 'flexible', 'published', '2026-01-01T00:00:00.000Z', NULL, 1, 365, 0);
      CREATE TABLE bookings (
        id TEXT PRIMARY KEY, quote_id TEXT NOT NULL UNIQUE, listing_id TEXT NOT NULL, traveller_id TEXT NOT NULL,
        host_id TEXT NOT NULL, check_in TEXT NOT NULL, check_out TEXT NOT NULL, guests INTEGER NOT NULL,
        lines TEXT NOT NULL, total INTEGER NOT NULL, cancellation_policy TEXT NOT NULL, status TEXT NOT NULL,
        idempotency_key TEXT, created_at TEXT NOT NULL
      );
      INSERT INTO bookings VALUES ('b1', 'q1', 'old', 'traveller', 'host', '2026-02-01', '2026-02-03', 1, '[]', 24000,
        'flexible', 'confirmed', NULL, '2026-01-02T00:00:00.000Z');
    `);
    old.close();

    const db = openDatabase(path);
    expect(db.prepare("SELECT booking_mode FROM listings WHERE id = 'old'").get()).toEqual({ booking_mode: 'instant' });
    expect(db.prepare("SELECT status, expires_at FROM bookings WHERE id = 'b1'").get()).toEqual({
      status: 'confirmed',
      expires_at: null,
    });
    db.close();

    openDatabase(path).close();
  });

  it('gives a booking made before cancellations existed no cancellation, and keeps it confirmed', () => {
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE bookings (
        id TEXT PRIMARY KEY, quote_id TEXT NOT NULL UNIQUE, listing_id TEXT NOT NULL, traveller_id TEXT NOT NULL,
        host_id TEXT NOT NULL, check_in TEXT NOT NULL, check_out TEXT NOT NULL, guests INTEGER NOT NULL,
        lines TEXT NOT NULL, total INTEGER NOT NULL, cancellation_policy TEXT NOT NULL, status TEXT NOT NULL,
        idempotency_key TEXT, created_at TEXT NOT NULL, expires_at TEXT
      );
      INSERT INTO bookings VALUES ('b2', 'q2', 'old', 'traveller', 'host', '2026-02-01', '2026-02-03', 1, '[]', 24000,
        'flexible', 'confirmed', NULL, '2026-01-02T00:00:00.000Z', NULL);
    `);
    old.close();

    const db = openDatabase(path);
    const columns = (db.prepare('PRAGMA table_info(bookings)').all() as unknown as { name: string }[]).map(
      column => column.name,
    );
    expect(columns).toEqual(expect.arrayContaining(['cancelled_by', 'cancelled_at', 'refundable']));
    expect(
      db.prepare("SELECT status, cancelled_by, cancelled_at, refundable FROM bookings WHERE id = 'b2'").get(),
    ).toEqual({ status: 'confirmed', cancelled_by: null, cancelled_at: null, refundable: null });
    // Its conditions start with one version, as it stands, brought by its traveller when it was made.
    expect(
      db.prepare("SELECT version, since, by_account_id, total FROM booking_conditions WHERE booking_id = 'b2'").all(),
    ).toEqual([{ version: 1, since: '2026-01-02T00:00:00.000Z', by_account_id: 'traveller', total: 24000 }]);
    db.close();
  });
});
