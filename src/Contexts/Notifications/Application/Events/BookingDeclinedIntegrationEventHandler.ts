import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingDeclinedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';

/**
 * The anti-corruption reaction to Booking's a request its host declined: its traveller is owed a notice, so they look elsewhere
 * (docs/adr/0120-an-accepted-request-gives-its-traveller-a-day-to-pay-and-tells-them.md). Booking's payload is read here and
 * nowhere else in this context.
 */
export class BookingDeclinedIntegrationEventHandler extends EventHandler<BookingDeclinedIntegrationEvent> {
  constructor(private readonly owing: NoticeOwing) {
    super();
  }

  async execute(event: BookingDeclinedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const owed = await this.owing.owe({
      kind: 'booking-declined',
      accountId: event.payload.travellerId,
      bookingId: event.payload.bookingId,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
