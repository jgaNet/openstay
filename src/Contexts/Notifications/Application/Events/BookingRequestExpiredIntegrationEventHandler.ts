import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingRequestExpiredIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';

/**
 * The anti-corruption reaction to Booking's a request nobody decided in time: its traveller is owed a notice, so they look elsewhere
 * (docs/adr/0120-an-accepted-request-gives-its-traveller-a-day-to-pay-and-tells-them.md). Booking's payload is read here and
 * nowhere else in this context.
 */
export class BookingRequestExpiredIntegrationEventHandler extends EventHandler<BookingRequestExpiredIntegrationEvent> {
  constructor(private readonly owing: NoticeOwing) {
    super();
  }

  async execute(event: BookingRequestExpiredIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const owed = await this.owing.owe({
      kind: 'booking-expired',
      accountId: event.payload.travellerId,
      bookingId: event.payload.bookingId,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
