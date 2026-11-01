import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { SqliteBookingQueries } from '@Contexts/Booking/Infrastructure/SqliteBookingQueries';
import { bookingsTable } from '@Contexts/Booking/Infrastructure/SqliteBookingStore';

describe('SqliteBookingQueries, the history of a booking made before it was kept', () => {
  const insert = (source: SqliteDataSource, id: string, status: string, extra: Record<string, unknown> = {}) => {
    const row: Record<string, unknown> = {
      id,
      quote_id: 'q',
      traveller_id: 'traveller',
      host_id: 'host',
      listing_id: 'listing',
      check_in: '2026-06-01',
      check_out: '2026-06-02',
      guests: 1,
      lines: '[]',
      total: 0,
      cancellation_policy: 'flexible',
      status,
      booked_at: '2026-05-01T10:00:00.000Z',
      version: 1,
      ...extra,
    };
    const columns = Object.keys(row);
    source.database
      .prepare(`INSERT INTO bookings (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
      .run(...(Object.values(row) as (string | number | null)[]));
  };

  it('has one entry, from the state it was in, by whom its row says made it', async () => {
    const source = SqliteDataSource.open(':memory:');
    bookingsTable(source);
    insert(source, 'instant', 'confirmed');
    insert(source, 'accepted', 'confirmed', { expires_at: '2026-05-02T10:00:00.000Z' });
    insert(source, 'cancelled', 'cancelled', {
      cancelled_by: 'traveller',
      cancelled_at: '2026-05-03T10:00:00.000Z',
      refundable: 0,
      refund_status: 'owed',
    });
    insert(source, 'expired', 'expired', { expires_at: '2026-05-02T10:00:00.000Z' });
    const queries = new SqliteBookingQueries(source, () => new Date('2026-05-10T00:00:00Z'));
    new SqliteBookingQueries(source); // a second start adds nothing

    expect(await queries.historyOf('instant')).toEqual([
      { status: 'confirmed', by: null, at: '2026-05-01T10:00:00.000Z' },
    ]);
    expect(await queries.historyOf('accepted')).toEqual([
      { status: 'confirmed', by: 'host', at: '2026-05-01T10:00:00.000Z' },
    ]);
    expect(await queries.historyOf('cancelled')).toEqual([
      { status: 'cancelled', by: 'traveller', at: '2026-05-03T10:00:00.000Z' },
    ]);
    expect(await queries.historyOf('expired')).toEqual([
      { status: 'expired', by: null, at: '2026-05-02T10:00:00.000Z' },
    ]);
    expect(await queries.historyOf('nothing')).toEqual([]);
  });
});
