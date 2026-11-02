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

  it('gives a payments table made before strong authentication the status requires_action, and keeps its payments', () => {
    const old = new DatabaseSync(path);
    // Its booking is not made here, so foreign keys are off while the old table is made and filled.
    old.exec('PRAGMA foreign_keys = OFF;');
    old.exec(`
      CREATE TABLE payments (
        id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES bookings(id), amount INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('requires_payment', 'succeeded', 'failed')),
        pay_url TEXT NOT NULL, fee INTEGER, created_at TEXT NOT NULL
      );
      CREATE INDEX payments_by_booking ON payments (booking_id);
      INSERT INTO payments VALUES ('pay_old', 'b9', 38500, 'succeeded', 'https://pay.example/pay_old', 287,
        '2026-01-03T00:00:00.000Z');
    `);
    old.close();

    const db = openDatabase(path);
    expect(db.prepare("SELECT status, fee, action_url FROM payments WHERE id = 'pay_old'").get()).toEqual({
      status: 'succeeded',
      fee: 287,
      action_url: null,
    });
    db.exec(
      "UPDATE payments SET status = 'requires_action', action_url = 'https://bank.example/a' WHERE id = 'pay_old'",
    );
    expect(db.prepare("SELECT status, action_url FROM payments WHERE id = 'pay_old'").get()).toEqual({
      status: 'requires_action',
      action_url: 'https://bank.example/a',
    });
    const indexes = (db.prepare('PRAGMA index_list(payments)').all() as unknown as { name: string }[]).map(
      index => index.name,
    );
    expect(indexes).toContain('payments_by_booking');
    db.close();

    openDatabase(path).close();
  });

  it('gives a payment, a refund and a payout made before their settled times the creation time as theirs, and keeps them', () => {
    const old = new DatabaseSync(path);
    // Their booking and payment are not made here, so foreign keys are off while the old tables are made and filled.
    old.exec('PRAGMA foreign_keys = OFF;');
    old.exec(`
      CREATE TABLE payments (
        id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES bookings(id), amount INTEGER NOT NULL,
        status TEXT NOT NULL, pay_url TEXT NOT NULL, action_url TEXT, fee INTEGER, created_at TEXT NOT NULL
      );
      CREATE TABLE refunds (
        id TEXT PRIMARY KEY, payment_id TEXT NOT NULL REFERENCES payments(id), booking_id TEXT NOT NULL REFERENCES bookings(id),
        amount INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, host_refund_id TEXT
      );
      CREATE TABLE payouts (
        id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES bookings(id), host_id TEXT NOT NULL REFERENCES accounts(id),
        account_id TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL
      );
      INSERT INTO payments VALUES ('pay_old', 'b9', 38500, 'succeeded', 'https://pay.example/pay_old', NULL, 287,
        '2026-01-03T00:00:00.000Z');
      INSERT INTO refunds VALUES ('re_old', 'pay_old', 'b9', 1000, 'succeeded', '2026-01-04T00:00:00.000Z', NULL);
      INSERT INTO payouts VALUES ('po_old', 'b9', 'h1', 'acct_1', 37000, 'paid', '2026-01-05T00:00:00.000Z');
    `);
    old.close();

    const db = openDatabase(path);
    expect(db.prepare("SELECT paid_at FROM payments WHERE id = 'pay_old'").get()).toEqual({
      paid_at: '2026-01-03T00:00:00.000Z',
    });
    expect(db.prepare("SELECT succeeded_at FROM refunds WHERE id = 're_old'").get()).toEqual({
      succeeded_at: '2026-01-04T00:00:00.000Z',
    });
    expect(db.prepare("SELECT paid_at FROM payouts WHERE id = 'po_old'").get()).toEqual({
      paid_at: '2026-01-05T00:00:00.000Z',
    });
    db.close();

    openDatabase(path).close();
  });

  it('gives a refunds table made before refunds could fail one refund per payment, and keeps its refunds', () => {
    const old = new DatabaseSync(path);
    // Its payment and booking are not made here, so foreign keys are off while the old table is made and filled.
    old.exec('PRAGMA foreign_keys = OFF;');
    old.exec(`
      CREATE TABLE refunds (
        id TEXT PRIMARY KEY, payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id),
        booking_id TEXT NOT NULL REFERENCES bookings(id), amount INTEGER NOT NULL, status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      INSERT INTO refunds VALUES ('re_old', 'pay_old', 'b9', 38500, 'pending', '2026-01-04T00:00:00.000Z');
    `);
    old.close();

    const db = openDatabase(path);
    expect(db.prepare("SELECT id, status, amount FROM refunds WHERE id = 're_old'").get()).toEqual({
      id: 're_old',
      status: 'pending',
      amount: 38500,
    });
    // A payment may have a second refund, after the first one failed; a status is one the provider says. Its payment and
    // booking are not made here, so foreign keys are off for these inserts.
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(
      "INSERT INTO refunds (id, payment_id, booking_id, amount, status, created_at) VALUES ('re_new', 'pay_old', 'b9', 1000, 'pending', '2026-01-05T00:00:00.000Z')",
    );
    expect(() =>
      db.exec(
        "INSERT INTO refunds (id, payment_id, booking_id, amount, status, created_at) VALUES ('re_bad', 'pay_old', 'b9', 1000, 'guessed', '2026-01-05T00:00:00.000Z')",
      ),
    ).toThrow();
    db.close();

    openDatabase(path).close();
  });
});
