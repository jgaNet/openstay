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

  it('gives each booking of a file made before booking history one entry, the state it was in, and keeps it once when the file is opened again', () => {
    const path = join(folder, 'before-history.db');
    // The schema as it stood before booking history: the first nine migrations, then one booking in each state.
    const before = new DatabaseSync(path);
    for (const migration of MIGRATIONS.slice(0, 9)) {
      before.exec(migration);
    }
    before.exec(`
      PRAGMA user_version = 9;
      INSERT INTO accounts VALUES ('host', 'host@example.com', 'x', '["host"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO accounts VALUES ('guest', 'guest@example.com', 'x', '["traveller"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
                            status, created_at, published_at)
        VALUES ('loft', 'host', 'Loft', 'Lisbon', 2, 9000, 0, 'flexible', 'published',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO quotes VALUES ('quote', 'loft', 'guest', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                                 '2027-01-01T00:30:00.000Z', '2027-01-01T00:00:00.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, expires_at, created_at)
        VALUES ('asked', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                'requested', '2027-01-02T00:00:00.000Z', '2027-01-01T00:00:00.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, created_at)
        VALUES ('declined', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                'declined', '2027-01-01T00:00:01.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, created_at)
        VALUES ('instant', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                'confirmed', '2027-01-01T00:00:02.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, created_at, cancelled_by, cancelled_at, refundable)
        VALUES ('cancelled-by-host', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000,
                'flexible', 'cancelled', '2027-01-01T00:00:03.000Z', 'host', '2027-01-05T10:00:00.000Z', 18000);
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, created_at)
        VALUES ('lapsed', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                'expired', '2027-01-01T00:00:04.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, created_at, cancelled_by, cancelled_at, refundable)
        VALUES ('cancelled-by-traveller', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]',
                18000, 'flexible', 'cancelled', '2027-01-01T00:00:05.000Z', 'traveller', '2027-01-06T10:00:00.000Z', 0);
    `);
    before.close();

    const read = () => {
      const database = openDatabase(path);
      try {
        return database.prepare('SELECT booking_id, status, by_account_id, at FROM booking_history ORDER BY seq').all();
      } finally {
        database.close();
      }
    };
    const history = read();
    const again = read();

    expect(history).toEqual([
      { booking_id: 'asked', status: 'requested', by_account_id: 'guest', at: '2027-01-01T00:00:00.000Z' },
      { booking_id: 'declined', status: 'declined', by_account_id: 'host', at: '2027-01-01T00:00:01.000Z' },
      { booking_id: 'instant', status: 'confirmed', by_account_id: null, at: '2027-01-01T00:00:02.000Z' },
      {
        booking_id: 'cancelled-by-host',
        status: 'cancelled',
        by_account_id: 'host',
        at: '2027-01-05T10:00:00.000Z',
      },
      { booking_id: 'lapsed', status: 'expired', by_account_id: null, at: '2027-01-01T00:00:04.000Z' },
      {
        booking_id: 'cancelled-by-traveller',
        status: 'cancelled',
        by_account_id: 'guest',
        at: '2027-01-06T10:00:00.000Z',
      },
    ]);
    expect(again).toEqual(history);
  });
  it('gives the quotes and bookings of a file made before house rules the rules that were then in force', () => {
    const path = join(folder, 'before-house-rules.db');
    // The schema as it stood before house rules: every migration up to the notices.
    const before = new DatabaseSync(path);
    for (const migration of MIGRATIONS.slice(0, 11)) {
      before.exec(migration);
    }
    before.exec(`
      PRAGMA user_version = 11;
      INSERT INTO accounts VALUES ('host', 'host@example.com', 'x', '["host"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO accounts VALUES ('guest', 'guest@example.com', 'x', '["traveller"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
                            status, created_at, published_at)
        VALUES ('loft', 'host', 'Loft', 'Lisbon', 2, 9000, 0, 'flexible', 'published',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO quotes (id, listing_id, viewer_id, check_in, check_out, guests, nights, lines_json, total,
                          cancellation_policy, valid_until, created_at)
        VALUES ('quote', 'loft', 'guest', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                '2027-01-01T00:30:00.000Z', '2027-01-01T00:00:00.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, idempotency_key, created_at)
        VALUES ('trip', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                'confirmed', 'key-1', '2027-01-01T00:00:00.000Z');
    `);
    before.close();

    const database = openDatabase(path);
    const undeclared = {
      pets: false,
      smoking: false,
      events: false,
      checkInFrom: '15:00',
      checkOutBefore: '11:00',
    };
    const quote = database.prepare("SELECT house_rules_json AS rules FROM quotes WHERE id = 'quote'").get() as {
      rules: string;
    };
    const booking = database.prepare("SELECT house_rules_json AS rules FROM bookings WHERE id = 'trip'").get() as {
      rules: string;
    };
    const listing = database
      .prepare("SELECT amenities_json AS amenities, house_rules_json AS rules FROM listings WHERE id = 'loft'")
      .get() as {
      amenities: string;
      rules: string;
    };
    database.close();

    expect(JSON.parse(quote.rules)).toEqual(undeclared);
    expect(JSON.parse(booking.rules)).toEqual(undeclared);
    expect(JSON.parse(listing.rules)).toEqual(undeclared);
    expect(listing.amenities).toBe('[]');
  });

  it('gives each booking of a file made before booking conditions its first version from its quote, and a booking changed before it one more', () => {
    const path = join(folder, 'before-conditions.db');
    // The schema as it stood before booking conditions: the first 22 migrations, then two bookings, one of them changed.
    const before = new DatabaseSync(path);
    for (const migration of MIGRATIONS.slice(0, 22)) {
      before.exec(migration);
    }
    before.exec(`
      PRAGMA user_version = 22;
      INSERT INTO accounts VALUES ('host', 'host@example.com', 'x', '["host"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO accounts VALUES ('guest', 'guest@example.com', 'x', '["traveller"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
                            status, created_at, published_at)
        VALUES ('loft', 'host', 'Loft', 'Lisbon', 2, 9000, 0, 'flexible', 'published',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO quotes (id, listing_id, viewer_id, check_in, check_out, guests, nights, lines_json, total,
                          cancellation_policy, valid_until, created_at, house_rules_json)
        VALUES ('quote', 'loft', 'guest', '2027-01-10', '2027-01-12', 2, 2,
                '[{"label":"Nights","for":"host","amount":18000}]', 18000, 'flexible',
                '2027-01-01T00:30:00.000Z', '2027-01-01T00:00:00.000Z',
                '{"pets":true,"smoking":false,"events":false,"checkInFrom":"16:30","checkOutBefore":"10:00"}');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, created_at)
        VALUES ('instant', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2,
                '[{"label":"Nights","for":"host","amount":18000}]', 18000, 'flexible', 'confirmed',
                '2027-01-01T00:00:02.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, created_at, house_rules_json)
        VALUES ('moved', 'quote', 'loft', 'guest', 'host', '2027-01-20', '2027-01-22', 2, 2,
                '[{"label":"Nights","for":"host","amount":24000}]', 24000, 'flexible', 'confirmed',
                '2027-01-01T00:00:03.000Z',
                '{"pets":true,"smoking":false,"events":false,"checkInFrom":"16:30","checkOutBefore":"10:00"}');
      INSERT INTO booking_history (booking_id, status, by_account_id, at)
        VALUES ('moved', 'confirmed', NULL, '2027-01-01T00:00:03.000Z');
      INSERT INTO booking_history (booking_id, status, by_account_id, at)
        VALUES ('moved', 'changed', 'guest', '2027-01-05T10:00:00.000Z');
    `);
    before.close();

    const read = () => {
      const database = openDatabase(path);
      try {
        return database
          .prepare(
            `SELECT booking_id, version, since, by_account_id, check_in, check_out, guests, lines_json, total,
                    cancellation_policy, house_rules_json
               FROM booking_conditions ORDER BY booking_id, version`,
          )
          .all();
      } finally {
        database.close();
      }
    };
    const conditions = read();
    const again = read();

    const quoted = '[{"label":"Nights","for":"host","amount":18000}]';
    const rules = '{"pets":true,"smoking":false,"events":false,"checkInFrom":"16:30","checkOutBefore":"10:00"}';
    expect(conditions).toEqual([
      {
        booking_id: 'instant',
        version: 1,
        since: '2027-01-01T00:00:02.000Z',
        by_account_id: 'guest',
        check_in: '2027-01-10',
        check_out: '2027-01-12',
        guests: 2,
        lines_json: quoted,
        total: 18000,
        cancellation_policy: 'flexible',
        house_rules_json: rules,
      },
      {
        booking_id: 'moved',
        version: 1,
        since: '2027-01-01T00:00:03.000Z',
        by_account_id: 'guest',
        check_in: '2027-01-10',
        check_out: '2027-01-12',
        guests: 2,
        lines_json: quoted,
        total: 18000,
        cancellation_policy: 'flexible',
        house_rules_json: rules,
      },
      {
        booking_id: 'moved',
        version: 2,
        since: '2027-01-05T10:00:00.000Z',
        by_account_id: 'guest',
        check_in: '2027-01-20',
        check_out: '2027-01-22',
        guests: 2,
        lines_json: '[{"label":"Nights","for":"host","amount":24000}]',
        total: 24000,
        cancellation_policy: 'flexible',
        house_rules_json: rules,
      },
    ]);
    expect(again).toEqual(conditions);
  });

  it('gives each booking confirmed before lapses a time to pay an hour after its confirmation, and keeps the rest of it', () => {
    const path = join(folder, 'before-lapses.db');
    // The schema as it stood before lapses: every migration before the one that adds payment_due_by.
    const lapse = MIGRATIONS.findIndex(migration => migration.includes('payment_due_by'));
    const before = new DatabaseSync(path);
    for (const migration of MIGRATIONS.slice(0, lapse)) {
      before.exec(migration);
    }
    before.exec(`
      PRAGMA user_version = ${lapse};
      INSERT INTO accounts VALUES ('host', 'host@example.com', 'x', '["host"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO accounts VALUES ('guest', 'guest@example.com', 'x', '["traveller"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
                            status, created_at, published_at)
        VALUES ('loft', 'host', 'Loft', 'Lisbon', 2, 9000, 0, 'flexible', 'published',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO quotes (id, listing_id, viewer_id, check_in, check_out, guests, nights, lines_json, total,
                          cancellation_policy, valid_until, created_at)
        VALUES ('quote', 'loft', 'guest', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                '2027-01-01T00:30:00.000Z', '2027-01-01T00:00:00.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, created_at)
        VALUES ('accepted', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000,
                'flexible', 'confirmed', '2027-01-01T00:00:00.000Z'),
               ('instant', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000,
                'flexible', 'confirmed', '2027-01-03T00:00:00.000Z'),
               ('declined', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000,
                'flexible', 'declined', '2027-01-04T00:00:00.000Z');
      INSERT INTO booking_history (booking_id, status, by_account_id, at)
        VALUES ('accepted', 'confirmed', 'host', '2027-01-02T10:00:00.000Z');
    `);
    before.close();

    const database = openDatabase(path);
    const rows = database.prepare('SELECT id, status, payment_due_by FROM bookings ORDER BY id').all();
    database.exec(`UPDATE bookings SET status = 'lapsed' WHERE id = 'instant'`);
    const lapsed = database.prepare("SELECT status FROM bookings WHERE id = 'instant'").get();
    database.close();

    expect(rows).toEqual([
      { id: 'accepted', status: 'confirmed', payment_due_by: '2027-01-02T11:00:00.000Z' },
      { id: 'declined', status: 'declined', payment_due_by: null },
      { id: 'instant', status: 'confirmed', payment_due_by: '2027-01-03T01:00:00.000Z' },
    ]);
    expect(lapsed).toEqual({ status: 'lapsed' });
  });

  it('keeps the payouts of a file made before failed payouts were owed again, and holds one live payout per booking', () => {
    const path = join(folder, 'before-failed-payouts.db');
    // The schema as it stood before this migration: a booking had one payout, and it had failed.
    const again = MIGRATIONS.findIndex(migration => migration.includes('payouts_one_live'));
    const before = new DatabaseSync(path);
    for (const migration of MIGRATIONS.slice(0, again)) {
      before.exec(migration);
    }
    before.exec(`
      PRAGMA user_version = ${again};
      INSERT INTO accounts VALUES ('host', 'host@example.com', 'x', '["host"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO accounts VALUES ('guest', 'guest@example.com', 'x', '["traveller"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
                            status, created_at, published_at)
        VALUES ('loft', 'host', 'Loft', 'Lisbon', 2, 9000, 0, 'flexible', 'published',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO quotes (id, listing_id, viewer_id, check_in, check_out, guests, nights, lines_json, total,
                          cancellation_policy, valid_until, created_at)
        VALUES ('quote', 'loft', 'guest', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000, 'flexible',
                '2027-01-01T00:30:00.000Z', '2027-01-01T00:00:00.000Z');
      INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights,
                            lines_json, total, cancellation_policy, status, created_at, house_rules_json,
                            payment_due_by)
        VALUES ('trip', 'quote', 'loft', 'guest', 'host', '2027-01-10', '2027-01-12', 2, 2, '[]', 18000,
                'flexible', 'confirmed', '2027-01-01T00:00:00.000Z', '{}', '2027-01-01T01:00:00.000Z');
      INSERT INTO payouts (id, provider_id, booking_id, host_id, account_id, amount, status, created_at)
        VALUES ('first', 'po_1', 'trip', 'host', 'acct_1', 16000, 'failed', '2027-01-11T10:00:00.000Z');
    `);
    before.close();

    const database = openDatabase(path);
    const kept = database.prepare('SELECT id, provider_id, amount, status FROM payouts').all();
    database.exec(
      `INSERT INTO payouts (id, booking_id, host_id, account_id, amount, status, created_at)
         VALUES ('second', 'trip', 'host', 'acct_1', 16000, 'requested', '2027-01-12T10:00:00.000Z')`,
    );
    // A second live payout for the booking is refused, while a failed one may be kept beside it.
    const refusedSecondLive = (() => {
      try {
        database.exec(
          `INSERT INTO payouts (id, booking_id, host_id, account_id, amount, status, created_at)
             VALUES ('third', 'trip', 'host', 'acct_1', 16000, 'pending', '2027-01-13T10:00:00.000Z')`,
        );
        return false;
      } catch {
        return true;
      }
    })();
    database.exec(
      `INSERT INTO payouts (id, booking_id, host_id, account_id, amount, status, created_at)
         VALUES ('fourth', 'trip', 'host', 'acct_1', 16000, 'failed', '2027-01-14T10:00:00.000Z')`,
    );
    const all = database.prepare('SELECT id, status FROM payouts ORDER BY id').all();
    const broken = database.prepare('PRAGMA foreign_key_check').all();
    database.close();

    expect(kept).toEqual([{ id: 'first', provider_id: 'po_1', amount: 16000, status: 'failed' }]);
    expect(refusedSecondLive).toBe(true);
    expect(all).toEqual([
      { id: 'first', status: 'failed' },
      { id: 'fourth', status: 'failed' },
      { id: 'second', status: 'requested' },
    ]);
    expect(broken).toEqual([]);
  });
});
