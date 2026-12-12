import { jest } from '@jest/globals';

import { EventBus } from '@Architecture/Application/EventBus';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { Id } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { EraseOutsideGuestsCommandEvent } from '@Contexts/Booking/Application/Commands/EraseOutsideGuests/EraseOutsideGuestsCommandEvent';
import { EraseOutsideGuestsCommandHandler } from '@Contexts/Booking/Application/Commands/EraseOutsideGuests/EraseOutsideGuestsCommandHandler';
import {
  ImportedNightsBlockedEvent,
  ImportedNightsReleasedEvent,
} from '@Contexts/Booking/Domain/Calendar/CalendarEvents';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { OutsideCalendarUrls } from '@Contexts/Booking/Domain/Calendar/OutsideCalendar';
import { OutsideStay } from '@Contexts/Booking/Domain/OutsideStay/OutsideStay';
import { OutsideStayDetails } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayDetails';
import { PostgresHolds } from '@Contexts/Booking/Infrastructure/PostgresHolds';
import { PostgresListingCalendars } from '@Contexts/Booking/Infrastructure/PostgresListingCalendars';
import { PostgresOutsideStays } from '@Contexts/Booking/Infrastructure/PostgresOutsideStays';

import { AccountClosedIntegrationEventHandler } from './AccountClosedIntegrationEventHandler';
import { ImportedNightsBlockedHandler } from './ImportedNightsBlockedHandler';
import { ImportedNightsReleasedHandler } from './ImportedNightsReleasedHandler';

const at = new Date('2027-03-01T12:00:00Z');
const host = { id: new Id('host-1'), managesOrganisation: false };
const A = 'https://www.airbnb.com/calendar/ical/1.ics';
const B = 'https://calendar.example.com/b.ics';
const ics = (...events: [string, string, string][]) =>
  [
    'BEGIN:VCALENDAR',
    ...events.flatMap(([uid, start, end]) => [
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTART;VALUE=DATE:${start.replace(/-/g, '')}`,
      `DTEND;VALUE=DATE:${end.replace(/-/g, '')}`,
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].join('\n');

let database: PostgresDatabase;
let calendars: PostgresListingCalendars;
let stays: PostgresOutsideStays;
let holds: PostgresHolds;
const eventBus = { connect: jest.fn(), publish: jest.fn(), subscribe: jest.fn() } as unknown as EventBus;

beforeEach(async () => {
  database = await openEphemeralDatabase();
  calendars = new PostgresListingCalendars(database);
  stays = new PostgresOutsideStays(database);
  holds = new PostgresHolds(database);
  await database.migrate();
});

afterEach(async () => {
  await database.close();
});

const context = () => {
  const outbox = new InMemoryOutbox();
  return new ExecutionContext({
    traceId: 'reaction',
    eventBus,
    unitOfWork: new InMemoryUnitOfWork([outbox.store], outbox),
    auth: {},
  });
};

/** The listing's calendar as a sweep leaves it: each calendar read with these events. */
async function swept(answers: Record<string, [string, string, string][]>): Promise<void> {
  const calendar =
    (await calendars.findByListing('listing-1')) ?? ListingCalendar.create({ listingId: 'listing-1', hostId: host.id });
  if (calendar.outsideCalendarUrls.length === 0)
    calendar.linkOutsideCalendars(host, OutsideCalendarUrls.create([A, B]).data as OutsideCalendarUrls, at);
  for (const [url, events] of Object.entries(answers)) calendar.syncOutsideCalendar(url, ics(...events), at);
  await calendars.save(calendar);
}

const blocked = () =>
  new ImportedNightsBlockedHandler(calendars, stays).execute(
    ImportedNightsBlockedEvent.set({ listingId: 'listing-1', from: '', to: '', nights: 1 }),
    context(),
  );
const released = (when = at) =>
  new ImportedNightsReleasedHandler(calendars, stays, () => when).execute(
    ImportedNightsReleasedEvent.set({ listingId: 'listing-1', from: '', to: '', nights: 1 }),
    context(),
  );

describe('The policies that follow the events of the outside calendars (the outside-stays storm)', () => {
  it('gives each event its stay, once, its channel guessed from its calendar, and moves it when the event moves', async () => {
    await swept({ [A]: [['e1', '2027-04-01', '2027-04-04']], [B]: [['e1', '2027-05-01', '2027-05-02']] });
    await blocked();
    await blocked();

    const first = await stays.ofListing('listing-1');
    expect(first.map(stay => [stay.channel, stay.checkIn, stay.checkOut])).toEqual([
      ['airbnb', '2027-04-01', '2027-04-04'],
      ['other', '2027-05-01', '2027-05-02'],
    ]);

    await swept({ [A]: [['e1', '2027-04-02', '2027-04-06']] });
    await blocked();
    const moved = await stays.findById(first[0].id);
    expect(moved!.toView()).toMatchObject({ checkIn: '2027-04-02', checkOut: '2027-04-06', status: 'active' });
    expect(await stays.ofListing('listing-1')).toHaveLength(2);
  });

  it('ends the stay whose event left its calendar, and moves the one whose event shrank', async () => {
    await swept({
      [A]: [
        ['e1', '2027-04-01', '2027-04-04'],
        ['e2', '2027-06-01', '2027-06-08'],
      ],
    });
    await blocked();

    await swept({ [A]: [['e2', '2027-06-01', '2027-06-03']] });
    await released();

    const [ended, shrunk] = await stays.ofListing('listing-1');
    expect(ended).toMatchObject({ checkIn: '2027-04-01', status: 'ended', stayed: false });
    expect(shrunk).toMatchObject({ checkIn: '2027-06-01', checkOut: '2027-06-03', status: 'active' });
  });

  it("erases the guests' names three years after their stays ended, at the clock's time, and keeps the stays", async () => {
    const stay = OutsideStay.recordedByHand({
      listingId: 'listing-1',
      hostId: host.id,
      by: host,
      range: NightRange.create({ from: '2027-04-01', to: '2027-04-04' }).data as NightRange,
      details: OutsideStayDetails.create({ guestName: 'Ada', amount: 100, currency: 'EUR' }).data as OutsideStayDetails,
    }).data as OutsideStay;
    await stays.save(stay);

    const sweep = (when: string) =>
      new EraseOutsideGuestsCommandHandler(stays, () => new Date(when)).execute(
        EraseOutsideGuestsCommandEvent.set({}),
        context(),
      );
    expect((await sweep('2030-04-03T23:00:00Z')).data).toEqual({ erased: 0 });
    expect((await sweep('2030-04-04T00:00:00Z')).data).toEqual({ erased: 1 });
    expect((await stays.findById(stay.id))!.toView()).toMatchObject({
      guestName: null,
      guestErased: true,
      amount: 100,
    });
  });

  it("erases the guests' names of a host whose account closed, at once", async () => {
    const stay = OutsideStay.recordedByHand({
      listingId: 'listing-1',
      hostId: host.id,
      by: host,
      range: NightRange.create({ from: '2027-04-01', to: '2027-04-04' }).data as NightRange,
      details: OutsideStayDetails.create({ guestName: 'Ada' }).data as OutsideStayDetails,
    }).data as OutsideStay;
    await stays.save(stay);

    const closed = await new AccountClosedIntegrationEventHandler(holds, calendars, () => at, stays).execute(
      AccountClosedIntegrationEvent.set({ accountId: 'host-1' } as never),
      context(),
    );
    expect(closed.isSuccess()).toBe(true);
    expect((await stays.findById(stay.id))!.toView().guestName).toBeNull();
  });
});
