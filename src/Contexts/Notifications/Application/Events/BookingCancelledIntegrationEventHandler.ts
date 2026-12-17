import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';

/**
 * The anti-corruption reaction to Booking's cancelled stay: the party that did not cancel is owed a notice (the cancellation-notices
 * storm). The traveller is told of a cancellation by the host or by the platform (the stays of a suspended host,
 * docs/adr/0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md); the host, of one by the traveller or by the platform,
 * when the fact names the host (a fact published before it did tells the host nothing). Booking's payload is read here and nowhere
 * else in this context.
 */
export class BookingCancelledIntegrationEventHandler extends EventHandler<BookingCancelledIntegrationEvent> {
  constructor(private readonly owing: NoticeOwing) {
    super();
  }

  async execute(event: BookingCancelledIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, travellerId, hostId, by, checkIn, checkOut } = event.payload;
    const days = checkIn && checkOut ? { checkIn, checkOut } : {};

    if (by !== 'traveller') {
      const owed = await this.owing.owe({ kind: 'booking-cancelled', accountId: travellerId, bookingId, by, ...days });
      if (owed.isFailure()) return owed;
      if (owed.data) publishDomainEvents(owed.data, context);
    }

    if (by !== 'host' && hostId) {
      const owed = await this.owing.owe({ kind: 'host-booking-cancelled', hostId, bookingId, by, ...days });
      if (owed.isFailure()) return owed;
      if (owed.data) publishDomainEvents(owed.data, context);
    }
    return Result.ok();
  }
}
