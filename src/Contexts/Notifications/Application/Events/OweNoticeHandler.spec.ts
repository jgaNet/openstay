import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';
import { freshDatabaseUrl } from '@Architecture/Infrastructure/PostgreSQL/freshDatabaseUrl';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { OweNoticeHandler } from '@Contexts/Notifications/Application/Events/OweNoticeHandler';
import { PostgresDeliveries } from '@Contexts/Notifications/Infrastructure/PostgresDeliveries';

/**
 * A booking owes its host one notice (ADR 14): the same fact handed out again, as the relay does after a crash until the
 * reaction has committed, owes nothing more; and the table refuses a second notice for the booking.
 */
describe('OweNoticeHandler', () => {
  it('owes one notice per booking, however often the fact arrives', async () => {
    const database = new PostgresDatabase(await freshDatabaseUrl());
    const deliveries = new PostgresDeliveries(database);
    const handler = new OweNoticeHandler(deliveries, 'booking-confirmed');
    const context = new ExecutionContext({
      traceId: 'notice',
      auth: {},
      eventBus: new InMemoryEventBus({ eventEmitter: new EventEmitter() }),
    });
    const confirmed = BookingConfirmedIntegrationEvent.set({
      bookingId: 'b-1',
      listingId: 'l-1',
      hostId: 'ines',
      travellerId: 'tom',
      total: 42000,
      checkIn: '2026-12-01',
      touristTax: 0,
    });

    expect(await deliveries.hasNoticeFor('b-1')).toBe(false);
    expect((await handler.execute(confirmed, context)).isSuccess()).toBe(true);
    expect((await handler.execute(confirmed, context)).isSuccess()).toBe(true);

    const { rows } = await database.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM notifications.deliveries WHERE booking_id = 'b-1'`,
      [],
    );
    expect(Number(rows[0].n)).toBe(1);
    await expect(
      database.query(
        `INSERT INTO notifications.deliveries (id, kind, host_id, booking_id, attempts, next_attempt_at, created_at, version)
         VALUES ('other', 'x', 'ines', 'b-1', 0, '2026-11-01', '2026-11-01', 1)`,
        [],
      ),
    ).rejects.toThrow();
    await database.close();
  });
});
