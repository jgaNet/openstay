import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { BookingSourcesYear } from '@Contexts/Booking/Domain/Booking/BookingSourcesYear';

import { PostgresBookingQueries } from './PostgresBookingQueries';
import { PostgresBookings } from './PostgresBookings';

/**
 * Where a host's bookings came from (the direct-channel storm), as the store answers it: the host's confirmed stays that check in in
 * the year, per month and per source, with their nights; a booking stored before sources reads as a link's.
 */
let database: PostgresDatabase;
let queries: PostgresBookingQueries;
beforeEach(async () => {
  database = await openEphemeralDatabase();
  new PostgresBookings(database);
  await database.migrate();
  queries = new PostgresBookingQueries(database, () => new Date('2027-06-01T00:00:00Z'));
});
afterEach(() => database.close());

let seq = 0;
async function stored(fields: Record<string, string | number | null>) {
  const row: Record<string, string | number | null> = {
    id: `booking-${++seq}`,
    listing_id: 'listing-1',
    traveller_id: `traveller-${seq}`,
    host_id: 'host-1',
    check_in: '2027-03-02',
    check_out: '2027-03-05',
    guests: 2,
    cancellation_policy: 'flexible',
    lines_json: '[]',
    made_at: '2027-01-01T10:00:00.000Z',
    status: 'confirmed',
    version: 1,
    ...fields,
  };
  const columns = Object.keys(row);
  await database.run(
    `INSERT INTO bookings (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    ...Object.values(row),
  );
}

const year = (raw: string) => BookingSourcesYear.create(raw).data!;

describe('PostgresBookingQueries.findSourcesByMonth', () => {
  it('counts the host’s confirmed stays per month of their check-in and per source, with their nights', async () => {
    await stored({ source: 'widget' });
    await stored({ source: 'widget', check_in: '2027-03-20', check_out: '2027-03-27' });
    await stored({ source: 'hostPage', check_in: '2027-03-30', check_out: '2027-04-02' });
    await stored({ source: 'search', check_in: '2027-01-10', check_out: '2027-01-11' });
    await stored({ source: 'assistant', check_in: '2027-04-01', check_out: '2027-04-03' });

    expect(await queries.findSourcesByMonth('host-1', year('2027'))).toEqual([
      { month: '2027-01', source: 'search', bookings: 1, nights: 1 },
      { month: '2027-03', source: 'hostPage', bookings: 1, nights: 3 },
      { month: '2027-03', source: 'widget', bookings: 2, nights: 10 },
      { month: '2027-04', source: 'assistant', bookings: 1, nights: 2 },
    ]);
  });

  it('leaves out what is not confirmed, another host’s stays, and another year’s', async () => {
    await stored({ source: 'widget' });
    for (const status of ['requested', 'declined', 'expired', 'cancelled', 'lapsed'])
      await stored({ source: 'widget', status });
    await stored({ source: 'widget', host_id: 'host-2' });
    await stored({ source: 'widget', check_in: '2026-12-31', check_out: '2027-01-02' });
    await stored({ source: 'widget', check_in: '2028-01-01', check_out: '2028-01-02' });

    expect(await queries.findSourcesByMonth('host-1', year('2027'))).toEqual([
      { month: '2027-03', source: 'widget', bookings: 1, nights: 3 },
    ]);
  });

  it('reads a booking stored before sources were kept as a link’s', async () => {
    await stored({});
    expect(await queries.findSourcesByMonth('host-1', year('2027'))).toEqual([
      { month: '2027-03', source: 'link', bookings: 1, nights: 3 },
    ]);
  });
});
