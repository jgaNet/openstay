import { migrateAsAnEarlierVersion, openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { conditionsOf, PostgresBookings } from './PostgresBookings';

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

  /** Stores a booking row as an earlier version of the schema left it: the given columns only. */
  async function insertBooking(database: PostgresDatabase, row: Record<string, string | number | null>) {
    const columns = Object.keys(row);
    await database.run(
      `INSERT INTO bookings (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      ...Object.values(row),
    );
  }

  it('gives each one version: the conditions it stands on, from when it was made, by its traveller', async () => {
    const database = await openEphemeralDatabase();
    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);
    await database.exec('DROP TABLE booking_conditions');

    await insertBooking(database, bookingRow('plain'));

    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);

    expect(await conditionsOf(database, 'plain')).toEqual([
      {
        version: 1,
        since: made,
        by: 'traveller-1',
        checkIn: '2027-03-02',
        checkOut: '2027-03-05',
        guests: 2,
        lines: [{ label: 'Nights', for: 'host', amount: 30000 }],
        // A booking made before the nights were kept has none: nothing is guessed for it.
        nightlyPrices: [],
        cancellationPolicy: 'flexible',
        houseRules: { pets: true, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      },
    ]);
    await database.close();
  });

  it('of a booking changed before them: the version it stands on, from its last change, by whoever changed it', async () => {
    const database = await openEphemeralDatabase();
    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);
    await database.exec('DROP TABLE booking_conditions');
    await insertBooking(
      database,
      bookingRow('moved', {
        check_in: '2027-03-10',
        check_out: '2027-03-12',
        lines_json: '[]',
        made_at: made,
        version: 2,
      }),
    );
    await database.run(
      "INSERT INTO booking_history (booking_id, status, by_account, at) VALUES ('moved', 'changed', 'traveller-1', ?)",
      changed,
    );

    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);

    expect((await conditionsOf(database, 'moved')).map(v => [v.version, v.since, v.by, v.checkIn])).toEqual([
      [1, changed, 'traveller-1', '2027-03-10'],
    ]);
    await database.close();
  });

  it('are given once: opening the database again adds none', async () => {
    const database = await openEphemeralDatabase();
    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);
    await database.exec('DROP TABLE booking_conditions');
    await insertBooking(database, bookingRow('once', { made_at: made }));

    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);
    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);

    expect(await conditionsOf(database, 'once')).toHaveLength(1);
    await database.close();
  });
});
