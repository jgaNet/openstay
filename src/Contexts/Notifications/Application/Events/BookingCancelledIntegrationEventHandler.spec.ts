import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingCancelledIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingCancelledIntegrationEventHandler';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

/** Booking's cancelled stay, as the integration event carries it. */
const cancelled = (by: 'traveller' | 'host' | 'platform', bookingId = 'booking-1') =>
  BookingCancelledIntegrationEvent.set({
    bookingId,
    travellerId: 'traveller-1',
    by,
    refundable: 12000,
    cancelledAt: '2026-11-10T10:00:00.000Z',
  });

describe('a stay the platform cancelled owes its traveller one notice', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let handler: BookingCancelledIntegrationEventHandler;
  let bus: InMemoryEventBus;

  const context = () =>
    new ExecutionContext({
      traceId: 'cancelled-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    handler = new BookingCancelledIntegrationEventHandler(
      new NoticeOwing(notices, new PostgresNoticePreferences(database), { languageOf: async () => 'en' }),
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  const handle = (event: ReturnType<typeof cancelled>) => handler.handle(bus.publish(event, context()));

  it('owes the traveller one notice when the platform cancelled the stay', async () => {
    const done = await handle(cancelled('platform'));

    expect(done.status).toBe('SENT');
    const [owed] = await notices.findOwed();
    expect(owed.body).toEqual({
      kind: 'booking-cancelled',
      accountId: 'traveller-1',
      bookingId: 'booking-1',
      lang: 'en',
    });
  });

  it('owes nothing when the traveller or the host cancelled it', async () => {
    await handle(cancelled('traveller'));
    await handle(cancelled('host'));

    expect(await notices.findOwed()).toHaveLength(0);
  });

  it('owes one cancellation notice per booking, however often the fact arrives', async () => {
    await handle(cancelled('platform'));
    await handle(cancelled('platform'));

    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('keeps the cancellation notice apart from the host notice the same booking already owes', async () => {
    await notices.save(
      Notice.create({ kind: 'booking-confirmed', hostId: 'host-1', bookingId: 'booking-1', lang: 'en' }),
    );

    await handle(cancelled('platform'));

    const owed = await notices.findOwed();
    expect(owed.map(notice => notice.body.kind).sort()).toEqual(['booking-cancelled', 'booking-confirmed']);
  });
});
