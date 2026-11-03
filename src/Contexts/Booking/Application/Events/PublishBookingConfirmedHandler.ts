import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingConfirmedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

/**
 * Tells the other contexts that a booking was confirmed, in the published words of the shared kernel (ADR 11). The fact is
 * made durable with the reaction's own transaction and relayed after its commit, so Booking itself never reaches the
 * outside service and a host hears of each booking once it is durable.
 */
export class PublishBookingConfirmedHandler extends EventHandler<BookingConfirmedEvent> {
  async execute(event: BookingConfirmedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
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
