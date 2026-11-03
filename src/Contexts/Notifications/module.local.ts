import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import {
  BookingConfirmedIntegrationEvent,
  BookingRequestedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingConfirmedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingConfirmedIntegrationEventHandler';
import { BookingRequestedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingRequestedIntegrationEventHandler';
import { NoticeDelivery } from '@Contexts/Notifications/Application/NoticeDelivery';
import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';
import { HttpNoticeService } from '@Contexts/Notifications/Infrastructure/HttpNoticeService';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

/**
 * The Notifications context, wired to the database and to the outside notification service at `notifyUrl`. It is only wired
 * when there is a service: without one nothing is owed, nothing is stored and nothing is sent. Every new booking and every
 * new request owes its host one notice, from the facts Booking publishes; `delivery` offers the owed notices to the service
 * until it accepts them, and the composition root runs it on a timer (docs/adr/0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md).
 */
export function notificationsWiring(database: PostgresDatabase, notifyUrl: string) {
  const notices = new PostgresNotices(database);
  const owing = new NoticeOwing(notices);

  const module = new Module({
    name: 'Notifications',
    integrationEvents: [
      {
        event: BookingConfirmedIntegrationEvent,
        handlers: [new BookingConfirmedIntegrationEventHandler(owing)],
      },
      {
        event: BookingRequestedIntegrationEvent,
        handlers: [new BookingRequestedIntegrationEventHandler(owing)],
      },
    ],
  });

  const delivery = new NoticeDelivery(notices, new HttpNoticeService(notifyUrl));
  return { module, delivery };
}
