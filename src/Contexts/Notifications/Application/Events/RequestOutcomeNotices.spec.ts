import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import {
  BookingAcceptedIntegrationEvent,
  BookingDeclinedIntegrationEvent,
  BookingRequestExpiredIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingAcceptedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingAcceptedIntegrationEventHandler';
import { BookingDeclinedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingDeclinedIntegrationEventHandler';
import { BookingRequestExpiredIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingRequestExpiredIntegrationEventHandler';
import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';
import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

/** Booking's accepted request, as the integration event carries it. */
const accepted = (bookingId = 'booking-1') =>
  BookingAcceptedIntegrationEvent.set({
    bookingId,
    listingId: 'listing-1',
    travellerId: 'traveller-1',
    hostId: 'host-1',
    checkIn: '2027-04-02',
    checkOut: '2027-04-05',
    city: 'Lisbon',
    touristTax: 0,
    total: 32000,
    dueBy: '2026-12-07T10:00:00.000Z',
  });

describe('what became of a request owes its traveller one notice (ADR 120)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let preferences: PostgresNoticePreferences;
  let handler: BookingAcceptedIntegrationEventHandler;
  let bus: InMemoryEventBus;

  const context = () =>
    new ExecutionContext({
      traceId: 'accepted-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    preferences = new PostgresNoticePreferences(database);
    handler = new BookingAcceptedIntegrationEventHandler(
      new NoticeOwing(notices, preferences, { languageOf: async () => 'fr' }),
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  const handle = (event: ReturnType<typeof accepted>) => handler.handle(bus.publish(event, context()));

  it('owes the traveller a notice, in their language, about the booking to pay', async () => {
    const done = await handle(accepted());

    expect(done.status).toBe('SENT');
    const [owed] = await notices.findOwed();
    expect(owed.body).toEqual({
      kind: 'booking-accepted',
      accountId: 'traveller-1',
      bookingId: 'booking-1',
      lang: 'fr',
    });
  });

  it('owes one notice per booking, however often the fact arrives', async () => {
    await handle(accepted());
    await handle(accepted());

    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('is owed even to a traveller who turned off every notice they may turn off: the booking lapses unpaid', async () => {
    const off = NoticePreferences.defaultsFor('traveller-1');
    off.set({ 'booking-confirmed': false, 'booking-requested': false, message: false });
    await preferences.save(off);

    await handle(accepted());

    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('owes the traveller a notice when the host declined the request, and another kind when one expired', async () => {
    const owing = new NoticeOwing(notices, preferences, { languageOf: async () => 'en' });
    const ended = { bookingId: 'booking-2', listingId: 'listing-1', travellerId: 'traveller-1' };
    await new BookingDeclinedIntegrationEventHandler(owing).handle(
      bus.publish(BookingDeclinedIntegrationEvent.set(ended), context()),
    );
    await new BookingRequestExpiredIntegrationEventHandler(owing).handle(
      bus.publish(BookingRequestExpiredIntegrationEvent.set({ ...ended, bookingId: 'booking-3' }), context()),
    );

    const owed = (await notices.findOwed()).map(notice => notice.body);
    expect(owed).toEqual(
      expect.arrayContaining([
        { kind: 'booking-declined', accountId: 'traveller-1', bookingId: 'booking-2', lang: 'en' },
        { kind: 'booking-expired', accountId: 'traveller-1', bookingId: 'booking-3', lang: 'en' },
      ]),
    );
  });
});
