import { jest } from '@jest/globals';

import { EventBus } from '@Architecture/Application/EventBus';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { Id } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';

import { IOutsideCalendars } from '@Contexts/Booking/Application/Ports/IOutsideCalendars';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { OutsideCalendarUrls } from '@Contexts/Booking/Domain/Calendar/OutsideCalendar';
import { PostgresListingCalendars } from '@Contexts/Booking/Infrastructure/PostgresListingCalendars';

import { SyncOutsideCalendarsCommandEvent } from './SyncOutsideCalendarsCommandEvent';
import { SyncOutsideCalendarsCommandHandler } from './SyncOutsideCalendarsCommandHandler';

const at = new Date('2027-03-01T12:00:00Z');
const host = { id: new Id('host-1'), managesOrganisation: false };
const A = 'https://a.test/a.ics';
const B = 'https://b.test/b.ics';
const calendarOf = (start: string, end: string) =>
  `BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x\nDTSTART;VALUE=DATE:${start}\nDTEND;VALUE=DATE:${end}\nEND:VEVENT\nEND:VCALENDAR\n`;

let database: PostgresDatabase;
let calendars: PostgresListingCalendars;
let outbox: InMemoryOutbox;
const eventBus = { connect: jest.fn(), publish: jest.fn(), subscribe: jest.fn() } as unknown as EventBus;

beforeEach(async () => {
  database = await openEphemeralDatabase();
  calendars = new PostgresListingCalendars(database);
  await database.migrate();
  outbox = new InMemoryOutbox();
});

afterEach(async () => {
  await database.close();
});

const context = () =>
  new ExecutionContext({
    traceId: 'sweep',
    eventBus,
    unitOfWork: new InMemoryUnitOfWork([outbox.store], outbox),
    auth: {},
  });

async function following(...urls: string[]): Promise<void> {
  const calendar = ListingCalendar.create({ listingId: 'listing-1', hostId: host.id });
  calendar.linkOutsideCalendars(host, OutsideCalendarUrls.create(urls).data as OutsideCalendarUrls, at);
  await calendars.save(calendar);
}

describe('The sweep that fetches the outside calendars', () => {
  it('blocks the nights a calendar read holds, and keeps them when the next fetch fails', async () => {
    await following(A, B);
    const answers: Record<string, string | null> = { [A]: calendarOf('20270305', '20270307'), [B]: null };
    const outside: IOutsideCalendars = { nightsHeldAt: async url => answers[url] };
    const sweep = new SyncOutsideCalendarsCommandHandler(calendars, outside, () => at);

    expect((await sweep.execute(SyncOutsideCalendarsCommandEvent.set({}), context())).isSuccess()).toBe(true);
    const after = (await calendars.findByListing('listing-1'))!;
    expect(after.givesEveryNight(['2027-03-05'], at)).toBe(false);
    expect(after.importedCalendars()).toEqual([
      { url: A, lastAttemptAt: at.toISOString(), lastSyncAt: at.toISOString() },
      { url: B, lastAttemptAt: at.toISOString(), lastSyncAt: null },
    ]);

    answers[A] = null;
    const later = new Date('2027-03-01T13:00:00Z');
    await new SyncOutsideCalendarsCommandHandler(calendars, outside, () => later).execute(
      SyncOutsideCalendarsCommandEvent.set({}),
      context(),
    );
    const kept = (await calendars.findByListing('listing-1'))!;
    expect(kept.availability(['2027-03-05', '2027-03-06', '2027-03-07'], later).map(night => night.source)).toEqual([
      'import',
      'import',
      null,
    ]);
    expect(kept.importedCalendars()[0]).toEqual({
      url: A,
      lastAttemptAt: later.toISOString(),
      lastSyncAt: at.toISOString(),
    });
  });

  it('fetches nothing when no listing follows an outside calendar', async () => {
    const outside = { nightsHeldAt: jest.fn(async () => null) };
    const result = await new SyncOutsideCalendarsCommandHandler(calendars, outside, () => at).execute(
      SyncOutsideCalendarsCommandEvent.set({}),
      context(),
    );
    expect(result.isSuccess()).toBe(true);
    expect(outside.nightsHeldAt).not.toHaveBeenCalled();
  });
});
