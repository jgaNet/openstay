import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingRequestWithdrawnIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingRequestWithdrawnIntegrationEvents';

import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';

/**
 * The anti-corruption reaction to Booking's a request its traveller withdrew before its host answered: the host is owed a notice, by
 * email and in the inbox, never pushed, unless they turned the kind off (the withdraw-a-request storm). The traveller is not told: the
 * page answered them. Booking's payload is read here and nowhere else in this context.
 */
export class BookingRequestWithdrawnIntegrationEventHandler extends EventHandler<BookingRequestWithdrawnIntegrationEvent> {
  constructor(private readonly owing: NoticeOwing) {
    super();
  }

  async execute(event: BookingRequestWithdrawnIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, hostId, checkIn, checkOut } = event.payload;
    const owed = await this.owing.owe({ kind: 'booking-withdrawn', hostId, bookingId, checkIn, checkOut });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
