import { Id } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { ListingCalendar, ListingCalendarSnapshot } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';

import { PostgresListingCalendars } from './PostgresListingCalendars';

/**
 * A calendar is written as it is, and only where it changed (ADR 215): a night nobody touched keeps its row, a changed one is
 * updated in place, one no longer there is deleted; and a calendar no longer at its stored version writes nothing.
 */
let database: PostgresDatabase;
let calendars: PostgresListingCalendars;
beforeEach(async () => {
  database = await openEphemeralDatabase();
  calendars = new PostgresListingCalendars(database);
  await database.migrate();
});
afterEach(() => database.close());

const LISTING = 'listing-1';

/** The calendar as stored, with `change` applied to its snapshot, at the version it was read at. */
async function edited(
  change: (s: ListingCalendarSnapshot) => Partial<ListingCalendarSnapshot>,
): Promise<ListingCalendar> {
  const stored = (await calendars.findByListing(LISTING))!.toSnapshot();
  return ListingCalendar.fromSnapshot({ ...stored, ...change(stored) });
}

/** Each row of `table` for the listing, by its night, with the transaction that last wrote it. */
async function rows(table: string): Promise<Map<string, string>> {
  const found = await database.all<{ night: string; xmin: string }>(
    `SELECT night, xmin::text AS xmin FROM ${table} WHERE listing_id = ? ORDER BY night`,
    LISTING,
  );
  return new Map(found.map(row => [row.night, row.xmin]));
}

const booked = (night: string, bookingId: string, heldUntil: string | null = null) => ({ night, bookingId, heldUntil });

async function saveFirst(): Promise<void> {
  const calendar = ListingCalendar.create({ listingId: LISTING, hostId: new Id('host-1') });
  expect((await calendars.save(calendar)).isSuccess()).toBe(true);
  const filled = await edited(() => ({
    blockedNights: ['2027-03-01', '2027-03-02', '2027-03-03'],
    bookedNights: [
      booked('2027-04-01', 'b-1'),
      booked('2027-04-02', 'b-1'),
      booked('2027-04-10', 'b-2', '2027-03-01T10:00:00Z'),
    ],
    channelClosedNights: ['2027-05-01'],
    restrictions: [{ date: '2027-06-01', minNightsFromArrival: 2, closedToArrival: true, closedToDeparture: false }],
    elsewhereNights: [{ night: '2027-07-01', stayId: 'stay-1' }],
  }));
  expect((await calendars.save(filled)).isSuccess()).toBe(true);
}

describe('PostgresListingCalendars (ADR 215)', () => {
  it('writes only the nights that changed: an untouched night keeps its row', async () => {
    await saveFirst();
    const blockedBefore = await rows('blocked_nights');
    const bookedBefore = await rows('booked_nights');

    const calendar = await edited(s => ({
      blockedNights: [...s.blockedNights.filter(night => night !== '2027-03-03'), '2027-03-04'],
      bookedNights: [...s.bookedNights.filter(each => each.bookingId !== 'b-2'), booked('2027-04-10', 'b-2')],
    }));
    expect((await calendars.save(calendar)).isSuccess()).toBe(true);

    const blockedAfter = await rows('blocked_nights');
    expect([...blockedAfter.keys()]).toEqual(['2027-03-01', '2027-03-02', '2027-03-04']);
    expect(blockedAfter.get('2027-03-01')).toBe(blockedBefore.get('2027-03-01'));
    expect(blockedAfter.get('2027-03-02')).toBe(blockedBefore.get('2027-03-02'));
    expect(blockedAfter.get('2027-03-04')).not.toBe(blockedBefore.get('2027-03-01'));

    const bookedAfter = await rows('booked_nights');
    expect(bookedAfter.get('2027-04-01')).toBe(bookedBefore.get('2027-04-01'));
    expect(bookedAfter.get('2027-04-02')).toBe(bookedBefore.get('2027-04-02'));
    // The hold kept as a booking: the same night, a column changed, updated in place.
    expect(bookedAfter.get('2027-04-10')).not.toBe(bookedBefore.get('2027-04-10'));
  });

  it('reads back a calendar exactly as it was saved, and an emptied one with no row left', async () => {
    await saveFirst();
    const saved = await edited(() => ({}));
    const read = (await calendars.findByListing(LISTING))!.toSnapshot();
    expect(read).toEqual({ ...saved.toSnapshot(), version: read.version });

    const emptied = await edited(() => ({
      blockedNights: [],
      bookedNights: [],
      channelClosedNights: [],
      restrictions: [],
      elsewhereNights: [],
    }));
    expect((await calendars.save(emptied)).isSuccess()).toBe(true);
    for (const table of [
      'blocked_nights',
      'booked_nights',
      'channel_closed_nights',
      'night_restrictions',
      'elsewhere_nights',
    ]) {
      expect((await rows(table)).size).toBe(0);
    }
  });

  it('writes none of the nights of a calendar no longer at its stored version', async () => {
    await saveFirst();
    const first = await edited(s => ({ blockedNights: [...s.blockedNights, '2027-03-09'] }));
    const second = await edited(() => ({ blockedNights: [] }));
    expect((await calendars.save(first)).isSuccess()).toBe(true);

    const refused = await calendars.save(second);
    expect(refused.isFailure() && refused.error.constructor.name).toBe('ConcurrencyConflictException');
    expect([...(await rows('blocked_nights')).keys()]).toEqual([
      '2027-03-01',
      '2027-03-02',
      '2027-03-03',
      '2027-03-09',
    ]);
  });
});
