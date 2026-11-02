import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { conditionsOf, SqliteBookings } from './SqliteBookings';

/**
 * A database made before the conditions have bookings and no conditions table. Opening it gives each booking one version,
 * the conditions it stands on, once: from when it was made by its traveller, or from its last change by whoever changed
 * it (ADR 28).
 */
describe('The conditions of bookings made before them', () => {
  const made = '2027-01-01T10:00:00.000Z';
  const changed = '2027-01-05T10:00:00.000Z';

  function bookingRow(id: string, fields: Record<string, string | number | null> = {}) {
    return {
      id,
      listing_id: 'listing-1',
      traveller_id: 'traveller-1',
      host_id: 'host-1',
      check_in: '2027-03-02',
      check_out: '2027-03-05',
      guests: 2,
      cancellation_policy: 'flexible',
      house_rules_json: '{"pets":true,"smoking":false,"events":false,"checkInFrom":"15:00","checkOutBefore":"11:00"}',
      lines_json: '[{"label":"Nights","for":"host","amount":30000}]',
      made_at: made,
      version: 1,
      status: 'confirmed',
      expires_at: null,
      cancelled_by: null,
      cancelled_at: null,
      refundable: null,
      ...fields,
    };
  }

  it('gives each one version: the conditions it stands on, from when it was made, by its traveller', () => {
    const database = new SqliteDatabase(':memory:');
    new SqliteBookings(database);
    database.connection.exec('DROP TABLE booking_conditions');

    const row = bookingRow('plain');
    database.connection
      .prepare(
        `INSERT INTO bookings (id, listing_id, traveller_id, host_id, check_in, check_out, guests, cancellation_policy,
           house_rules_json, lines_json, idempotency_key, made_at, status, expires_at, cancelled_by, cancelled_at, refundable, version)
         VALUES (@id, @listing_id, @traveller_id, @host_id, @check_in, @check_out, @guests, @cancellation_policy,
           @house_rules_json, @lines_json, NULL, @made_at, @status, @expires_at, @cancelled_by, @cancelled_at, @refundable, @version)`,
      )
      .run(row);

    new SqliteBookings(database);

    expect(conditionsOf(database, 'plain')).toEqual([
      {
        version: 1,
        since: made,
        by: 'traveller-1',
        checkIn: '2027-03-02',
        checkOut: '2027-03-05',
        guests: 2,
        lines: [{ label: 'Nights', for: 'host', amount: 30000 }],
        cancellationPolicy: 'flexible',
        houseRules: { pets: true, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      },
    ]);
  });

  it('of a booking changed before them: the version it stands on, from its last change, by whoever changed it', () => {
    const database = new SqliteDatabase(':memory:');
    new SqliteBookings(database);
    database.connection.exec('DROP TABLE booking_conditions');
    database.connection
      .prepare(
        `INSERT INTO bookings (id, listing_id, traveller_id, host_id, check_in, check_out, guests, cancellation_policy,
           house_rules_json, lines_json, made_at, status, version)
         VALUES ('moved', 'listing-1', 'traveller-1', 'host-1', '2027-03-10', '2027-03-12', 2, 'flexible',
           '{"pets":true,"smoking":false,"events":false,"checkInFrom":"15:00","checkOutBefore":"11:00"}', '[]', ?, 'confirmed', 2)`,
      )
      .run(made);
    database.connection
      .prepare(
        "INSERT INTO booking_history (booking_id, status, by_account, at) VALUES ('moved', 'changed', 'traveller-1', ?)",
      )
      .run(changed);

    new SqliteBookings(database);

    expect(conditionsOf(database, 'moved').map(v => [v.version, v.since, v.by, v.checkIn])).toEqual([
      [1, changed, 'traveller-1', '2027-03-10'],
    ]);
  });

  it('are given once: opening the database again adds none', () => {
    const database = new SqliteDatabase(':memory:');
    new SqliteBookings(database);
    database.connection.exec('DROP TABLE booking_conditions');
    database.connection
      .prepare(
        `INSERT INTO bookings (id, listing_id, traveller_id, host_id, check_in, check_out, guests, cancellation_policy,
           house_rules_json, lines_json, made_at, status, version)
         VALUES ('once', 'listing-1', 'traveller-1', 'host-1', '2027-03-02', '2027-03-05', 2, 'flexible',
           '{"pets":true,"smoking":false,"events":false,"checkInFrom":"15:00","checkOutBefore":"11:00"}', '[]', ?, 'confirmed', 1)`,
      )
      .run(made);

    new SqliteBookings(database);
    new SqliteBookings(database);

    expect(conditionsOf(database, 'once')).toHaveLength(1);
  });
});
