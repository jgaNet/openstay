import { Module } from '@Architecture/Application';

import {
  BookingConfirmedIntegrationEvent,
  BookingRequestedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { applicationDatabase } from '@Bootstrap/Fastify/database';
import {
  BookingConfirmedIntegrationEventHandler,
  BookingRequestedIntegrationEventHandler,
} from '@Contexts/Notifications/Application/Events';
import { DeliverNoticesSweep } from '@Contexts/Notifications/Application/Sweeps/DeliverNoticesSweep';
import { HttpNoticeService } from '@Contexts/Notifications/Infrastructure/Http/HttpNoticeService';
import { PostgresDeliveryRepository } from '@Contexts/Notifications/Infrastructure/Postgres/PostgresDeliveryRepository';

/** Notices owed, in the application's database, written in the reaction's own transaction (docs/adr/0010). */
const deliveries = new PostgresDeliveryRepository(applicationDatabase);

/**
 * The sender of owed notices, or nothing when no service is configured: NOTIFY_URL is read when the application starts.
 * Notices are owed whether or not there is a service to send them to.
 */
export function noticeSender(): DeliverNoticesSweep | undefined {
  const url = process.env.NOTIFY_URL;
  return url ? new DeliverNoticesSweep(deliveries, new HttpNoticeService(url)) : undefined;
}

/**
 * The Notifications context: a host is owed one notice for each booking confirmed and each request made, learnt
 * from the integration events Booking publishes. It has no command and no query.
 */
export const localNotificationsModule = new Module({
  name: 'Notifications',
  integrationEvents: [
    { event: BookingConfirmedIntegrationEvent, handlers: [new BookingConfirmedIntegrationEventHandler(deliveries)] },
    { event: BookingRequestedIntegrationEvent, handlers: [new BookingRequestedIntegrationEventHandler(deliveries)] },
  ],
});
