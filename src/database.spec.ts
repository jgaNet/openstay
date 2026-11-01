import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, openDatabase } from './database';

describe('the database', () => {
  let folder: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-database-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('dates the published listings of a file made before publication times were kept', () => {
    const path = join(folder, 'before.db');
    // The listings table as the schema stood before its publication time was added.
    const before = new DatabaseSync(path);
    before.exec(`CREATE TABLE listings (
        id                  TEXT PRIMARY KEY,
        host_id             TEXT NOT NULL,
        title               TEXT NOT NULL,
        city                TEXT NOT NULL,
        capacity            INTEGER NOT NULL,
        nightly_price       INTEGER NOT NULL,
        cleaning_fee        INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL,
        status              TEXT NOT NULL,
        created_at          TEXT NOT NULL
      );
      INSERT INTO listings VALUES
        ('live', 'host', 'Live', 'Lisbon', 2, 9000, 0, 'flexible', 'published', '2026-01-05T10:00:00.000Z'),
        ('draft', 'host', 'Draft', 'Lisbon', 2, 9000, 0, 'flexible', 'draft', '2026-01-06T10:00:00.000Z');
      PRAGMA user_version = 2;`);
    before.close();

    const database = openDatabase(path);
    const rows = database.prepare('SELECT id, published_at FROM listings ORDER BY id').all();
    database.close();

    expect(rows).toEqual([
      { id: 'draft', published_at: null },
      { id: 'live', published_at: '2026-01-05T10:00:00.000Z' },
    ]);
  });

  it('keeps the bookings and their held nights of a file made before booking requests, and books them as confirmed', () => {
    const path = join(folder, 'before-requests.db');
    // The schema as it stood before booking requests: the first seven migrations, then a confirmed booking.
    const before = new DatabaseSync(path);
    for (const migration of MIGRATIONS.slice(0, 7)) {
      before.exec(migration);
    }
    before.exec(`
      PRAGMA user_version = 7;
      INSERT INTO accounts VALUES ('host', 'host@example.com', 'x', '["host"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO accounts VALUES ('guest', 'guest@example.com', 'x', '["traveller"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
                            status, created_at, published_at)
        VALUES ('loft', 'host', 'Loft', 'Lisbon', 2, 9000, 0, 'flexible', 'published',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO quotes VALUES ('quote', 'loft', 'guest', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                                 '2027-01-01T00:30:00.000Z', '2027-01-01T00:00:00.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, idempotency_key, created_at)
        VALUES ('trip', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                'confirmed', 'key-1', '2027-01-01T00:00:00.000Z');
      INSERT INTO booked_nights VALUES ('loft', '2027-01-10', 'trip');
      INSERT INTO booked_nights VALUES ('loft', '2027-01-11', 'trip');
    `);
    before.close();

    const database = openDatabase(path);
    const bookings = database.prepare('SELECT id, status, expires_at, idempotency_key FROM bookings').all();
    const nights = database.prepare('SELECT night, booking_id FROM booked_nights ORDER BY night').all();
    const listing = database.prepare("SELECT booking_mode FROM listings WHERE id = 'loft'").get();
    const broken = database.prepare('PRAGMA foreign_key_check').all();
    database.close();

    expect(bookings).toEqual([{ id: 'trip', status: 'confirmed', expires_at: null, idempotency_key: 'key-1' }]);
    expect(nights).toEqual([
      { night: '2027-01-10', booking_id: 'trip' },
      { night: '2027-01-11', booking_id: 'trip' },
    ]);
    expect(listing).toEqual({ booking_mode: 'instant' });
    expect(broken).toEqual([]);
  });

  it('keeps a confirmed booking and its nights when a file made before cancellations is brought up to date, and then reads a cancellation with who, when and what is owed', () => {
    const path = join(folder, 'before-cancellation.db');
    // The schema as it stood before cancellations: the first eight migrations, then a confirmed booking holding two nights.
    const before = new DatabaseSync(path);
    for (const migration of MIGRATIONS.slice(0, 8)) {
      before.exec(migration);
    }
    before.exec(`
      PRAGMA user_version = 8;
      INSERT INTO accounts VALUES ('host', 'host@example.com', 'x', '["host"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO accounts VALUES ('guest', 'guest@example.com', 'x', '["traveller"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
                            status, created_at, published_at)
        VALUES ('loft', 'host', 'Loft', 'Lisbon', 2, 9000, 0, 'flexible', 'published',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO quotes VALUES ('quote', 'loft', 'guest', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                                 '2027-01-01T00:30:00.000Z', '2027-01-01T00:00:00.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, idempotency_key, created_at)
        VALUES ('trip', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                'confirmed', 'key-1', '2027-01-01T00:00:00.000Z');
      INSERT INTO booked_nights VALUES ('loft', '2027-01-10', 'trip');
      INSERT INTO booked_nights VALUES ('loft', '2027-01-11', 'trip');
    `);
    before.close();

    const database = openDatabase(path);
    const kept = database.prepare('SELECT status, cancelled_by, cancelled_at, refundable FROM bookings').all();
    const nights = database.prepare('SELECT night, booking_id FROM booked_nights ORDER BY night').all();
    // A cancellation keeps its who, when and what is owed back together: a status alone is refused.
    const halfCancelled = (() => {
      try {
        database.exec(`UPDATE bookings SET status = 'cancelled' WHERE id = 'trip'`);
        return false;
      } catch {
        return true;
      }
    })();
    database.exec(
      `UPDATE bookings SET status = 'cancelled', cancelled_by = 'host', cancelled_at = '2027-01-01T01:00:00.000Z',
                           refundable = 18000 WHERE id = 'trip'`,
    );
    const cancelled = database.prepare('SELECT status, cancelled_by, cancelled_at, refundable FROM bookings').get();
    database.close();

    expect(kept).toEqual([{ status: 'confirmed', cancelled_by: null, cancelled_at: null, refundable: null }]);
    expect(nights).toEqual([
      { night: '2027-01-10', booking_id: 'trip' },
      { night: '2027-01-11', booking_id: 'trip' },
    ]);
    expect(halfCancelled).toBe(true);
    expect(cancelled).toEqual({
      status: 'cancelled',
      cancelled_by: 'host',
      cancelled_at: '2027-01-01T01:00:00.000Z',
      refundable: 18000,
    });
  });
});
