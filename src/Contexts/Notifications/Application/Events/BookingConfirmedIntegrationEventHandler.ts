import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';

/**
 * The anti-corruption reaction to Booking's confirmed stay: the host of the listing is owed a notice about it. Its own
 * words are the notice's kind and body; Booking's payload is read here and nowhere else in this context.
 */
export class BookingConfirmedIntegrationEventHandler extends EventHandler<BookingConfirmedIntegrationEvent> {
  constructor(private readonly owing: NoticeOwing) {
    super();
  }

  async execute(event: BookingConfirmedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const owed = await this.owing.owe({
      kind: 'booking-confirmed',
      hostId: event.payload.hostId,
      bookingId: event.payload.bookingId,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
