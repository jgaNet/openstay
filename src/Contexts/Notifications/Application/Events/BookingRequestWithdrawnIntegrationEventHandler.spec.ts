import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { BookingRequestWithdrawnIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingRequestWithdrawnIntegrationEvents';

import { BookingRequestWithdrawnIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingRequestWithdrawnIntegrationEventHandler';
import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';
import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

/** Booking's request withdrawn by its traveller, as the integration event carries it. */
const withdrawn = (bookingId = 'booking-1') =>
  BookingRequestWithdrawnIntegrationEvent.set({
    bookingId,
    listingId: 'listing-1',
    travellerId: 'traveller-1',
    hostId: 'host-1',
    checkIn: '2027-04-02',
    checkOut: '2027-04-05',
    withdrawnAt: '2027-03-01T10:00:00.000Z',
  });

describe('a request its traveller withdrew owes its host one notice (the withdraw-a-request storm)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let preferences: PostgresNoticePreferences;
  let handler: BookingRequestWithdrawnIntegrationEventHandler;
  let bus: InMemoryEventBus;

  const context = () =>
    new ExecutionContext({
      traceId: 'withdrawn-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    preferences = new PostgresNoticePreferences(database);
    handler = new BookingRequestWithdrawnIntegrationEventHandler(
      new NoticeOwing(notices, preferences, { languageOf: async () => 'fr' }),
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  const handle = (event: ReturnType<typeof withdrawn>) => handler.handle(bus.publish(event, context()));

  it('owes the host a notice, in their language, with the stay’s days; the traveller is owed nothing', async () => {
    const done = await handle(withdrawn());

    expect(done.status).toBe('SENT');
    const owed = await notices.findOwed();
    expect(owed.map(notice => notice.body)).toEqual([
      {
        kind: 'booking-withdrawn',
        hostId: 'host-1',
        bookingId: 'booking-1',
        checkIn: '2027-04-02',
        checkOut: '2027-04-05',
        lang: 'fr',
      },
    ]);
  });

  it('owes one notice per booking, however often the fact arrives', async () => {
    await handle(withdrawn());
    await handle(withdrawn());

    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('owes nothing to a host who turned the kind off', async () => {
    const off = NoticePreferences.defaultsFor('host-1');
    off.set({ 'booking-withdrawn': false });
    await preferences.save(off);

    await handle(withdrawn());

    expect(await notices.findOwed()).toEqual([]);
    expect((await preferences.findByAccount('host-1'))?.allows('booking-withdrawn')).toBe(false);
  });
});
