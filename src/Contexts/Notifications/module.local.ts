import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';
import {
  BookingConfirmedIntegrationEvent,
  BookingRequestedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { OweNoticeHandler } from '@Contexts/Notifications/Application/Events/OweNoticeHandler';
import { SendOwedNoticesSweep } from '@Contexts/Notifications/Application/Sweeps/SendOwedNoticesSweep';
import { SqliteDeliveries } from '@Contexts/Notifications/Infrastructure/SqliteDeliveries';
import { HttpNoticeService } from '@Contexts/Notifications/Infrastructure/HttpNoticeService';

const deliveries = new SqliteDeliveries(SqliteDatabase.shared);

/**
 * The Notifications context (ADR 11): telling a host of each new booking and request through an outside service that may refuse
 * or fall silent, until it accepts, once. It owes a notice from the facts Booking publishes; it sends none of its own.
 *
 * Nothing is owed without a notification service (NOTIFY_URL), so the module has no reaction then, and the composition root runs
 * no sender: a booking made without one is not a notice owed. With a service, each booking owes its host one notice, kept with the
 * booking's own fact in the reaction's transaction.
 *
 * The module is made by the composition root, which reads NOTIFY_URL and gives it here.
 */
export function createNotificationsModule({ notifyUrl }: { notifyUrl?: string }): Module {
  if (notifyUrl === undefined) return new Module({ name: 'Notifications' });

  return new Module({
    name: 'Notifications',
    integrationEvents: [
      {
        event: BookingConfirmedIntegrationEvent,
        handlers: [new OweNoticeHandler(deliveries, 'booking-confirmed')],
      },
      {
        event: BookingRequestedIntegrationEvent,
        handlers: [new OweNoticeHandler(deliveries, 'booking-requested')],
      },
    ],
  });
}

/**
 * The sender of the notices owed to the service at `notifyUrl`: the composition root runs it on a timer, in a context of its own,
 * while the service is configured (ADR 11). It is not a command: nobody asks for it.
 */
export function createNoticeSender(notifyUrl: string): SendOwedNoticesSweep {
  return new SendOwedNoticesSweep(deliveries, new HttpNoticeService(notifyUrl));
}
