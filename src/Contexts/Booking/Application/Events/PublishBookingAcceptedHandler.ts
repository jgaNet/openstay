import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';

import { BookingRequestAcceptedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

/**
 * A request its host accepted is a confirmed booking: the other contexts hear of it as of one booked at once, in the same published
 * words (ADR 32). Payments opens the payment it owes; Notifications already told the host of the request (ADR 14).
 */
export class PublishBookingAcceptedHandler extends EventHandler<BookingRequestAcceptedEvent> {
  async execute(event: BookingRequestAcceptedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      BookingConfirmedIntegrationEvent.set({
        bookingId: event.payload.bookingId,
        listingId: event.payload.listingId,
        hostId: event.payload.hostId,
        travellerId: event.payload.travellerId,
        total: event.payload.total,
        checkIn: event.payload.checkIn,
        touristTax: event.payload.touristTax,
      }),
      context,
    );
    return Result.ok();
  }
}
