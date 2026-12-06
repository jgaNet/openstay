import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingDeclinedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingDeclinedEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/** Translates the fact a host's refusal records: the request is declined, which Notifications tells its traveller of (ADR 120). */
export class BookingDeclinedHandler extends EventHandler<BookingDeclinedEvent> {
  async execute(event: BookingDeclinedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, travellerId } = event.payload;
    publishIntegrationEvent(BookingDeclinedIntegrationEvent.set({ bookingId, listingId, travellerId }), context);
    return Result.ok();
  }
}
