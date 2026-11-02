import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingCancelledEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';

/** Tells other contexts, in the published language, that a booking was cancelled and what it owes back; Booking knows nothing of who listens. */
export class BookingCancelledHandler extends EventHandler<BookingCancelledEvent> {
  async execute(event: BookingCancelledEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, hostId, travellerId, checkIn, checkOut, refundable, refundableTax } = event.payload;
    publishIntegrationEvent(
      BookingCancelledIntegrationEvent.set({
        bookingId,
        listingId,
        hostId,
        travellerId,
        checkIn,
        checkOut,
        refundable,
        refundableTax,
      }),
      context,
    );
    return Result.ok();
  }
}
