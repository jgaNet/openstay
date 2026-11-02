import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingRequestAcceptedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';

/**
 * A host accepted a request: the booking is confirmed, and owes its total, as one made at once does. Booking says so in
 * the same published language, so that Payments opens the payment due (docs/adr/0029-paying-a-booking.md).
 */
export class BookingRequestAcceptedHandler extends EventHandler<BookingRequestAcceptedEvent> {
  async execute(event: BookingRequestAcceptedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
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
