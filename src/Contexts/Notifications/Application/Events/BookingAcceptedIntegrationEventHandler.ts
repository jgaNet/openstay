import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingAcceptedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';

/**
 * The anti-corruption reaction to Booking's accepted request: its traveller is owed a notice, since the stay is theirs only once
 * they pay it, before it lapses (docs/adr/0120-an-accepted-request-gives-its-traveller-a-day-to-pay-and-tells-them.md). Booking's
 * payload is read here and nowhere else in this context.
 */
export class BookingAcceptedIntegrationEventHandler extends EventHandler<BookingAcceptedIntegrationEvent> {
  constructor(private readonly owing: NoticeOwing) {
    super();
  }

  async execute(event: BookingAcceptedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const owed = await this.owing.owe({
      kind: 'booking-accepted',
      accountId: event.payload.travellerId,
      bookingId: event.payload.bookingId,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
