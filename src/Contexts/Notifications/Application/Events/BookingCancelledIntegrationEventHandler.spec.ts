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
    hostId: 'host-1',
    checkIn: '2026-12-03',
    checkOut: '2026-12-05',
  });

/** The same fact, as Booking published it before it named the host and the days. */
const cancelledBefore = (by: 'traveller' | 'host' | 'platform', bookingId = 'booking-1') =>
  BookingCancelledIntegrationEvent.set({
    bookingId,
    travellerId: 'traveller-1',
    by,
    refundable: 12000,
    cancelledAt: '2026-11-10T10:00:00.000Z',
  });

describe('a cancelled stay owes one notice to each party that did not cancel it', () => {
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

  it('owes the host one notice, and the traveller none, when the traveller cancelled the stay', async () => {
    const done = await handle(cancelled('traveller'));

    expect(done.status).toBe('SENT');
    const owed = await notices.findOwed();
    expect(owed.map(notice => notice.body)).toEqual([
      {
        kind: 'host-booking-cancelled',
        hostId: 'host-1',
        bookingId: 'booking-1',
        by: 'traveller',
        checkIn: '2026-12-03',
        checkOut: '2026-12-05',
        lang: 'en',
      },
    ]);
  });

  it('owes the traveller one notice, and the host none, when the host cancelled the stay', async () => {
    await handle(cancelled('host'));

    const owed = await notices.findOwed();
    expect(owed.map(notice => notice.body)).toEqual([
      {
        kind: 'booking-cancelled',
        accountId: 'traveller-1',
        bookingId: 'booking-1',
        by: 'host',
        checkIn: '2026-12-03',
        checkOut: '2026-12-05',
        lang: 'en',
      },
    ]);
  });

  it('owes both parties a notice when the platform cancelled the stay', async () => {
    await handle(cancelled('platform'));

    const owed = await notices.findOwed();
    expect(owed.map(notice => [notice.body.kind, 'by' in notice.body ? notice.body.by : null])).toEqual([
      ['booking-cancelled', 'platform'],
      ['host-booking-cancelled', 'platform'],
    ]);
  });

  it('tells a fact published before it named the host to the traveller alone, as it did', async () => {
    await handle(cancelledBefore('traveller'));
    await handle(cancelledBefore('platform', 'booking-2'));

    const owed = await notices.findOwed();
    expect(owed.map(notice => notice.body)).toEqual([
      { kind: 'booking-cancelled', accountId: 'traveller-1', bookingId: 'booking-2', by: 'platform', lang: 'en' },
    ]);
  });

  it('owes one cancellation notice per booking and party, however often the fact arrives', async () => {
    await handle(cancelled('platform'));
    await handle(cancelled('platform'));

    expect(await notices.findOwed()).toHaveLength(2);
  });

  it('keeps the cancellation notice apart from the host notice the same booking already owes', async () => {
    await notices.save(
      Notice.create({ kind: 'booking-confirmed', hostId: 'host-1', bookingId: 'booking-1', lang: 'en' }),
    );

    await handle(cancelled('platform'));

    const owed = await notices.findOwed();
    expect(owed.map(notice => notice.body.kind).sort()).toEqual([
      'booking-cancelled',
      'booking-confirmed',
      'host-booking-cancelled',
    ]);
  });
});
