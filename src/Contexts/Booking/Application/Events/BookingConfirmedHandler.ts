import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingConfirmedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';

/** Tells other contexts, in the published language, that a booking was confirmed; Booking knows nothing of who listens. */
export class BookingConfirmedHandler extends EventHandler<BookingConfirmedEvent> {
  async execute(event: BookingConfirmedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, hostId, travellerId, checkIn, checkOut, total, touristTax } = event.payload;
    publishIntegrationEvent(
      BookingConfirmedIntegrationEvent.set({
        bookingId,
        listingId,
        hostId,
        travellerId,
        checkIn,
        checkOut,
        total,
        touristTax,
      }),
      context,
    );
    return Result.ok();
  }
}
