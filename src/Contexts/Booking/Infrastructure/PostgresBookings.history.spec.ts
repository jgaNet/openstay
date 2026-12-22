import { migrateAsAnEarlierVersion, openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PostgresBookingQueries } from './PostgresBookingQueries';
import { PostgresBookings } from './PostgresBookings';

/**
 * A database made before the history has bookings and no history table. Opening it gives each booking one entry, the
 * state it was in, once; a request whose time ran out and was not yet recorded reads with its expiry after its request.
 */
describe('A booking history of bookings made before it', () => {
  const made = '2027-01-01T10:00:00.000Z';
  const later = '2027-01-02T10:00:00.000Z';
  const future = '2999-01-01T00:00:00.000Z';

  function bookingRow(id: string, fields: Record<string, string | number | null>) {
    return {
      id,
      listing_id: 'listing-1',
      traveller_id: 'traveller-1',
      host_id: 'host-1',
      check_in: '2027-03-02',
      check_out: '2027-03-05',
      guests: 2,
      cancellation_policy: 'flexible',
      lines_json: '[]',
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

  it('gives each one entry, the state it was in, and the history is not written again on the next open', async () => {
    const database = await openEphemeralDatabase();
    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);
    await database.exec('DROP TABLE booking_history');

    const rows = [
      bookingRow('confirmed', {}),
      bookingRow('requested', { status: 'requested', expires_at: future }),
      bookingRow('declined', { status: 'declined' }),
      bookingRow('expired', { status: 'expired', expires_at: later }),
      bookingRow('cancelled', { status: 'cancelled', cancelled_by: 'host', cancelled_at: later, refundable: 0 }),
    ];
    for (const row of rows) await insertBooking(database, row);

    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);
    const queries = new PostgresBookingQueries(database, () => new Date());
    const history = async (id: string) => (await queries.findHistory(id))?.entries;

    expect(await history('confirmed')).toEqual([{ status: 'confirmed', by: null, at: made }]);
    expect(await history('requested')).toEqual([{ status: 'requested', by: 'traveller-1', at: made }]);
    expect(await history('declined')).toEqual([{ status: 'declined', by: 'host-1', at: made }]);
    expect(await history('expired')).toEqual([{ status: 'expired', by: null, at: later }]);
    expect(await history('cancelled')).toEqual([{ status: 'cancelled', by: 'host-1', at: later }]);

    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);
    expect(await history('confirmed')).toHaveLength(1);
    await database.close();
  });

  it('shows a request past its time as expired, from its expiry, before the sweep has recorded it', async () => {
    const database = await openEphemeralDatabase();
    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);
    await database.exec('DROP TABLE booking_history');
    await insertBooking(
      database,
      bookingRow('stale', {
        status: 'requested',
        made_at: '2020-01-01T00:00:00.000Z',
        expires_at: '2020-01-02T00:00:00.000Z',
      }),
    );

    new PostgresBookings(database);
    await migrateAsAnEarlierVersion(database);
    const entries = (await new PostgresBookingQueries(database, () => new Date()).findHistory('stale'))?.entries;
    expect(entries).toEqual([
      { status: 'requested', by: 'traveller-1', at: '2020-01-01T00:00:00.000Z' },
      { status: 'expired', by: null, at: '2020-01-02T00:00:00.000Z' },
    ]);
    await database.close();
  });
});
