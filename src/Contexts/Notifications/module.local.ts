import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import {
  BookingCancelledIntegrationEvent,
  BookingConfirmedIntegrationEvent,
  BookingRequestedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { MessageSentIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { BookingCancelledIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingCancelledIntegrationEventHandler';
import { BookingConfirmedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingConfirmedIntegrationEventHandler';
import { BookingRequestedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/BookingRequestedIntegrationEventHandler';
import { MessageSentIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/MessageSentIntegrationEventHandler';
import { NoticeDelivery } from '@Contexts/Notifications/Application/NoticeDelivery';
import { MessageNoticeOwing } from '@Contexts/Notifications/Domain/MessageNotice/MessageNoticeOwing';
import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';
import { HttpNoticeService } from '@Contexts/Notifications/Infrastructure/HttpNoticeService';
import { PostgresNoticeWindows } from '@Contexts/Notifications/Infrastructure/PostgresNoticeWindows';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

/**
 * The Notifications context, wired to the database and to the outside notification service at `notifyUrl`. It is only wired
 * when there is a service: without one nothing is owed, nothing is stored and nothing is sent. Every new booking and every
 * new request owes its host one notice, from the facts Booking publishes; every new message owes the other side of its
 * conversation one notice per `messageNoticeWindowSeconds`, from the fact Messaging publishes; a stay the platform cancelled owes
 * its traveller one notice, from the fact Booking publishes. `delivery` offers the owed
 * notices to the service until it accepts them, and the composition root runs it on a timer
 * (docs/adr/0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md, docs/adr/0057-a-sent-message-is-announced-to-notifications-which-owes-the-notices.md).
 */
export function notificationsWiring(database: PostgresDatabase, notifyUrl: string, messageNoticeWindowSeconds = 900) {
  const notices = new PostgresNotices(database);
  const windows = new PostgresNoticeWindows(database);
  const owing = new NoticeOwing(notices);
  const messageOwing = new MessageNoticeOwing(windows, notices, messageNoticeWindowSeconds);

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
      {
        event: BookingCancelledIntegrationEvent,
        handlers: [new BookingCancelledIntegrationEventHandler(owing)],
      },
      {
        event: MessageSentIntegrationEvent,
        handlers: [new MessageSentIntegrationEventHandler(messageOwing)],
      },
    ],
  });

  const delivery = new NoticeDelivery(notices, new HttpNoticeService(notifyUrl));
  return { module, delivery };
}
