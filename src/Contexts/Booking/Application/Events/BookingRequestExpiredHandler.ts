import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingRequestExpiredIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingRequestExpiredEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/** Translates the fact the sweep records of a request nobody decided: it expired, which Notifications tells its traveller of (ADR 120). */
export class BookingRequestExpiredHandler extends EventHandler<BookingRequestExpiredEvent> {
  async execute(event: BookingRequestExpiredEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, travellerId } = event.payload;
    publishIntegrationEvent(BookingRequestExpiredIntegrationEvent.set({ bookingId, listingId, travellerId }), context);
    return Result.ok();
  }
}
