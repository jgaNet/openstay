import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { SqliteBookingQueries } from './SqliteBookingQueries';
import { SqliteBookings } from './SqliteBookings';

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

  it('gives each one entry, the state it was in, and the history is not written again on the next open', async () => {
    const database = new SqliteDatabase(':memory:');
    new SqliteBookings(database);
    database.connection.exec('DROP TABLE booking_history');

    const rows = [
      bookingRow('confirmed', {}),
      bookingRow('requested', { status: 'requested', expires_at: future }),
      bookingRow('declined', { status: 'declined' }),
      bookingRow('expired', { status: 'expired', expires_at: later }),
      bookingRow('cancelled', { status: 'cancelled', cancelled_by: 'host', cancelled_at: later, refundable: 0 }),
    ];
    for (const row of rows) {
      database.connection
        .prepare(
          `INSERT INTO bookings (id, listing_id, traveller_id, host_id, check_in, check_out, guests, cancellation_policy,
             lines_json, idempotency_key, made_at, status, expires_at, cancelled_by, cancelled_at, refundable, version)
           VALUES (@id, @listing_id, @traveller_id, @host_id, @check_in, @check_out, @guests, @cancellation_policy,
             @lines_json, NULL, @made_at, @status, @expires_at, @cancelled_by, @cancelled_at, @refundable, @version)`,
        )
        .run(row);
    }

    new SqliteBookings(database);
    const queries = new SqliteBookingQueries(database);
    const history = async (id: string) => (await queries.findHistory(id))?.entries;

    expect(await history('confirmed')).toEqual([{ status: 'confirmed', by: null, at: made }]);
    expect(await history('requested')).toEqual([{ status: 'requested', by: 'traveller-1', at: made }]);
    expect(await history('declined')).toEqual([{ status: 'declined', by: 'host-1', at: made }]);
    expect(await history('expired')).toEqual([{ status: 'expired', by: null, at: later }]);
    expect(await history('cancelled')).toEqual([{ status: 'cancelled', by: 'host-1', at: later }]);

    new SqliteBookings(database);
    expect(await history('confirmed')).toHaveLength(1);
    database.close();
  });

  it('shows a request past its time as expired, from its expiry, before the sweep has recorded it', async () => {
    const database = new SqliteDatabase(':memory:');
    new SqliteBookings(database);
    database.connection.exec('DROP TABLE booking_history');
    database.connection
      .prepare(
        `INSERT INTO bookings (id, listing_id, traveller_id, host_id, check_in, check_out, guests, cancellation_policy,
           lines_json, idempotency_key, made_at, status, expires_at, version)
         VALUES ('stale', 'listing-1', 'traveller-1', 'host-1', '2027-03-02', '2027-03-05', 2, 'flexible', '[]', NULL,
           '2020-01-01T00:00:00.000Z', 'requested', '2020-01-02T00:00:00.000Z', 1)`,
      )
      .run();

    new SqliteBookings(database);
    const entries = (await new SqliteBookingQueries(database).findHistory('stale'))?.entries;
    expect(entries).toEqual([
      { status: 'requested', by: 'traveller-1', at: '2020-01-01T00:00:00.000Z' },
      { status: 'expired', by: null, at: '2020-01-02T00:00:00.000Z' },
    ]);
    database.close();
  });
});
