import { Id } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { migrateAsAnEarlierVersion, openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { OutsideCalendarUrls } from '@Contexts/Booking/Domain/Calendar/OutsideCalendar';

import { PostgresListingCalendars } from './PostgresListingCalendars';

const at = new Date('2027-03-01T12:00:00Z');
const host = { id: new Id('host-1'), managesOrganisation: false };

let database: PostgresDatabase;

beforeEach(async () => {
  database = await openEphemeralDatabase();
});

afterEach(async () => {
  await database.close();
});

/** A calendar that follows `urls`, saved as today's code saves it, then its addresses written back as `http://`, as before ADR 157. */
async function linkedBefore(listingId: string, urls: string[], keepHttps: string[] = []): Promise<void> {
  const calendars = new PostgresListingCalendars(database);
  await migrateAsAnEarlierVersion(database);
  const calendar = ListingCalendar.create({ listingId, hostId: host.id });
  calendar.linkOutsideCalendars(host, OutsideCalendarUrls.create(urls).data as OutsideCalendarUrls, at);
  await calendars.save(calendar);
  for (const url of urls.filter(each => !keepHttps.includes(each))) {
    const old = url.replace(/^https:/, 'http:');
    await database.run('UPDATE outside_calendars SET url = ?, failure = ? WHERE url = ?', old, 'unreachable', url);
    await database.run(
      'INSERT INTO imported_nights (listing_id, url, night) VALUES (?, ?, ?), (?, ?, ?)',
      listingId,
      old,
      '2027-03-05',
      listingId,
      old,
      '2027-03-06',
    );
  }
}

const links = (listingId: string) =>
  database.all<{ url: string }>('SELECT url FROM outside_calendars WHERE listing_id = ? ORDER BY position', listingId);
const nights = (listingId: string) =>
  database.all<{ url: string; night: string }>(
    'SELECT url, night FROM imported_nights WHERE listing_id = ? ORDER BY url, night',
    listingId,
  );

describe('PostgresListingCalendars migration: the http outside calendars (ADR 160)', () => {
  it('follows a calendar linked as http:// at its https:// address, with the nights it imported, once', async () => {
    await linkedBefore('listing-1', ['https://www.airbnb.test/calendar/ical/1.ics', 'https://vrbo.test/2.ics']);
    expect(await links('listing-1')).toEqual([
      { url: 'http://www.airbnb.test/calendar/ical/1.ics' },
      { url: 'http://vrbo.test/2.ics' },
    ]);

    // The next start runs the declared statements again: the links are rewritten there.
    new PostgresListingCalendars(database);
    await migrateAsAnEarlierVersion(database);
    expect(await links('listing-1')).toEqual([
      { url: 'https://www.airbnb.test/calendar/ical/1.ics' },
      { url: 'https://vrbo.test/2.ics' },
    ]);
    expect(await nights('listing-1')).toEqual([
      { url: 'https://vrbo.test/2.ics', night: '2027-03-05' },
      { url: 'https://vrbo.test/2.ics', night: '2027-03-06' },
      { url: 'https://www.airbnb.test/calendar/ical/1.ics', night: '2027-03-05' },
      { url: 'https://www.airbnb.test/calendar/ical/1.ics', night: '2027-03-06' },
    ]);
    // The calendar reads them as https links: the sweep fetches them again, and their last failure stays until it does.
    const calendar = (await new PostgresListingCalendars(database).findByListing('listing-1'))!;
    expect(calendar.outsideCalendarUrls).toEqual([
      'https://www.airbnb.test/calendar/ical/1.ics',
      'https://vrbo.test/2.ics',
    ]);

    // A third start changes nothing.
    await migrateAsAnEarlierVersion(database);
    expect(await links('listing-1')).toEqual([
      { url: 'https://www.airbnb.test/calendar/ical/1.ics' },
      { url: 'https://vrbo.test/2.ics' },
    ]);
    expect(await nights('listing-1')).toHaveLength(4);
  });

  it('keeps an http link as it was when its listing already follows the same address over https', async () => {
    const calendars = new PostgresListingCalendars(database);
    await migrateAsAnEarlierVersion(database);
    const calendar = ListingCalendar.create({ listingId: 'listing-2', hostId: host.id });
    calendar.linkOutsideCalendars(
      host,
      OutsideCalendarUrls.create(['https://a.test/x.ics', 'https://b.test/x.ics']).data as OutsideCalendarUrls,
      at,
    );
    await calendars.save(calendar);
    // The second link was http://a.test/x.ics before ADR 157: the same address as the first, over http.
    await database.run(
      'UPDATE outside_calendars SET url = ? WHERE url = ?',
      'http://a.test/x.ics',
      'https://b.test/x.ics',
    );

    new PostgresListingCalendars(database);
    await migrateAsAnEarlierVersion(database);
    expect(await links('listing-2')).toEqual([{ url: 'https://a.test/x.ics' }, { url: 'http://a.test/x.ics' }]);
  });

  it('rewrites nothing on a database with no http link', async () => {
    await linkedBefore('listing-3', ['https://c.test/c.ics'], ['https://c.test/c.ics']);
    new PostgresListingCalendars(database);
    await migrateAsAnEarlierVersion(database);
    expect(await links('listing-3')).toEqual([{ url: 'https://c.test/c.ics' }]);
  });
});
