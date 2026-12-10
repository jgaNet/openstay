import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { StayPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { StayPaidIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/StayPaidIntegrationEventHandler';
import { ArrivalNoticeOwing } from '@Contexts/Notifications/Domain/ArrivalNotice/ArrivalNoticeOwing';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

/** Booking's paid stay, as the integration event carries it. */
const paid = (method: 'card' | 'direct' = 'card') =>
  StayPaidIntegrationEvent.set({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    travellerId: 'traveller-1',
    hostId: 'host-1',
    checkIn: '2027-03-02',
    checkOut: '2027-03-05',
    total: 32050,
    currency: 'EUR',
    method,
    paidAt: '2027-02-10T09:30:00.000Z',
    payoutReleasedBy: '2027-03-03T14:00:00.000Z',
    timeZone: 'Europe/Paris',
  });

describe('a stay paid by card owes its host and its traveller one notice each (ADR 118, ADR 121)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let handler: StayPaidIntegrationEventHandler;
  let bus: InMemoryEventBus;

  const context = () =>
    new ExecutionContext({
      traceId: 'paid-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    handler = new StayPaidIntegrationEventHandler(new ArrivalNoticeOwing(notices, { languageOf: async () => 'fr' }));
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  const handle = (event: ReturnType<typeof paid>) => handler.handle(bus.publish(event, context()));

  it('tells the host when the payout is released at the latest, and the traveller what they paid and when', async () => {
    await handle(paid());

    const owed = (await notices.findOwed()).map(notice => notice.body);
    expect(owed).toEqual([
      {
        kind: 'stay-paid',
        hostId: 'host-1',
        bookingId: 'booking-1',
        checkIn: '2027-03-02',
        checkOut: '2027-03-05',
        releasedBy: '2027-03-03T14:00:00.000Z',
        timeZone: 'Europe/Paris',
        lang: 'fr',
      },
      {
        kind: 'payment-confirmed',
        accountId: 'traveller-1',
        bookingId: 'booking-1',
        amount: 32050,
        currency: 'EUR',
        paidAt: '2027-02-10T09:30:00.000Z',
        checkIn: '2027-03-02',
        checkOut: '2027-03-05',
        timeZone: 'Europe/Paris',
        lang: 'fr',
      },
    ]);
  });

  it('owes each once, however often the fact arrives, and nothing for a stay paid directly', async () => {
    await handle(paid());
    await handle(paid());
    expect(await notices.findOwed()).toHaveLength(2);

    await database.run('DELETE FROM notices');
    await handle(paid('direct'));
    expect(await notices.findOwed()).toHaveLength(0);
  });
});
