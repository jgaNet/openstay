import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import {
  BookingConfirmedIntegrationEvent,
  BookingLapsedIntegrationEvent,
  PaymentReminderDueIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingConfirmedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingConfirmedIntegrationEventHandler';
import { BookingLapsedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingLapsedIntegrationEventHandler';
import { PaymentReminderDueIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/PaymentReminderDueIntegrationEventHandler';
import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

const now = new Date('2026-12-17T10:00:00.000Z');
const clock = () => now;
const confirmed = (total: number, overrides: Record<string, unknown> = {}) =>
  BookingConfirmedIntegrationEvent.set({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    travellerId: 'traveller-1',
    hostId: 'host-1',
    checkIn: '2026-12-23',
    checkOut: '2026-12-24',
    city: 'Le Gué-d’Alléré',
    touristTax: 0,
    total,
    dueBy: '2026-12-17T11:00:00.000Z',
    timeZone: 'Europe/Paris',
    ...overrides,
  });

describe('A payment deadline owes its notices once (the payment-deadline storm)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let owing: NoticeOwing;
  let bus: InMemoryEventBus;

  const context = () =>
    new ExecutionContext({
      traceId: 'payment-deadline-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    owing = new NoticeOwing(notices, new PostgresNoticePreferences(database), { languageOf: async () => 'fr' });
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('tells the host of a stay to pay that it awaits its payment, its dates, its deadline and how long its traveller has, and a free stay nothing of the kind', async () => {
    const handler = new BookingConfirmedIntegrationEventHandler(owing, clock);
    expect((await handler.handle(bus.publish(confirmed(100), context()))).status).toBe('SENT');
    const [owed] = await notices.findOwed();
    expect(owed.body).toEqual({
      kind: 'booking-confirmed',
      hostId: 'host-1',
      bookingId: 'booking-1',
      awaitingPayment: true,
      checkIn: '2026-12-23',
      checkOut: '2026-12-24',
      dueBy: '2026-12-17T11:00:00.000Z',
      timeZone: 'Europe/Paris',
      payWithinMinutes: 60,
      lang: 'fr',
    });

    // Past its deadline, or told without the listing's time zone, a stay to pay still awaits its payment (ADR 165).
    await database.run('DELETE FROM notices');
    await handler.handle(
      bus.publish(
        confirmed(100, { bookingId: 'booking-2', dueBy: '2026-12-17T09:00:00.000Z', timeZone: null }),
        context(),
      ),
    );
    const [late] = await notices.findOwed();
    expect(late.body).toEqual({
      kind: 'booking-confirmed',
      hostId: 'host-1',
      bookingId: 'booking-2',
      awaitingPayment: true,
      checkIn: '2026-12-23',
      checkOut: '2026-12-24',
      dueBy: '2026-12-17T09:00:00.000Z',
      lang: 'fr',
    });

    await database.run('DELETE FROM notices');
    await handler.handle(bus.publish(confirmed(0), context()));
    const [free] = await notices.findOwed();
    expect(free.body).toEqual({ kind: 'booking-confirmed', hostId: 'host-1', bookingId: 'booking-1', lang: 'fr' });
  });

  it('tells the host of a lapse once, and nobody of a lapse told before hosts were named', async () => {
    const handler = new BookingLapsedIntegrationEventHandler(owing);
    const lapsed = BookingLapsedIntegrationEvent.set({
      bookingId: 'booking-1',
      travellerId: 'traveller-1',
      hostId: 'host-1',
    });
    await handler.handle(bus.publish(lapsed, context()));
    await handler.handle(bus.publish(lapsed, context()));
    await handler.handle(bus.publish(BookingLapsedIntegrationEvent.set({ bookingId: 'booking-2' }), context()));

    const owed = await notices.findOwed();
    expect(owed.map(notice => notice.body)).toEqual([
      { kind: 'booking-lapsed', hostId: 'host-1', bookingId: 'booking-1', lang: 'fr' },
    ]);
  });

  it('reminds the traveller once of the minutes left, and not once the deadline passed', async () => {
    const handler = new PaymentReminderDueIntegrationEventHandler(owing, clock);
    const due = (bookingId: string, dueBy: string) =>
      PaymentReminderDueIntegrationEvent.set({ bookingId, travellerId: 'traveller-1', hostId: 'host-1', dueBy });
    await handler.handle(bus.publish(due('booking-1', '2026-12-17T10:15:00.000Z'), context()));
    await handler.handle(bus.publish(due('booking-1', '2026-12-17T10:15:00.000Z'), context()));
    await handler.handle(bus.publish(due('booking-2', '2026-12-17T09:59:00.000Z'), context()));

    const owed = await notices.findOwed();
    expect(owed.map(notice => notice.body)).toEqual([
      { kind: 'payment-reminder', accountId: 'traveller-1', bookingId: 'booking-1', payWithinMinutes: 15, lang: 'fr' },
    ]);
  });
});
