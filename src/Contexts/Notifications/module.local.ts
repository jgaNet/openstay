import { ExecutionContext, Module } from '@Architecture/Application';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import {
  BookingConfirmedIntegrationEvent,
  BookingRequestedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import {
  BookingConfirmedIntegrationEventHandler,
  BookingRequestedIntegrationEventHandler,
} from '@Contexts/Notifications/Application/Events';
import { NoticeSender } from '@Contexts/Notifications/Application/Services/NoticeSender';
import { HttpNoticeService } from '@Contexts/Notifications/Infrastructure/HttpNoticeService';
import { SqliteDeliveryRepository } from '@Contexts/Notifications/Infrastructure/SqliteDeliveryRepository';

// The deliveries are kept in the application's SQLite file (ADR 2); the outside service is at
// NOTIFY_URL (storm notify-the-host), and without it nothing is sent.
const database = SqliteDataSource.open(process.env.DATABASE_PATH || ':memory:');
const deliveries = new SqliteDeliveryRepository(database);
const notifyUrl = process.env.NOTIFY_URL || '';

/** Notifications: each new booking and request owes its host one notice, from Booking's facts (ADR 9). */
export const localNotificationsModule = new Module({
  name: 'Notifications',
  integrationEvents: [
    { event: BookingConfirmedIntegrationEvent, handlers: [new BookingConfirmedIntegrationEventHandler(deliveries)] },
    { event: BookingRequestedIntegrationEvent, handlers: [new BookingRequestedIntegrationEventHandler(deliveries)] },
  ],
});

const sender = notifyUrl ? new NoticeSender(deliveries, new HttpNoticeService(notifyUrl)) : null;

/** Whether there is a service to send to: NOTIFY_URL is set. */
export const notifying = sender !== null;

/**
 * Sends every notice that is due (storm hot spot: a scheduled sender). The composition root runs it on a
 * short schedule, in a context with no caller; without NOTIFY_URL it does nothing.
 */
export async function sendDueNotices(context: ExecutionContext, now: Date = new Date()): Promise<void> {
  await sender?.sendDue(context, now);
}
