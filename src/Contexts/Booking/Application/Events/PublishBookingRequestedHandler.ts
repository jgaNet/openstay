import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingRequestedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { BookingRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

/**
 * Tells the other contexts that a traveller asked to book a request listing, in the published words of the shared kernel
 * (ADR 11). Accepting or declining the request tells no one: the host already knows of it.
 */
export class PublishBookingRequestedHandler extends EventHandler<BookingRequestedEvent> {
  async execute(event: BookingRequestedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      BookingRequestedIntegrationEvent.set({ bookingId: event.payload.bookingId, hostId: event.payload.hostId }),
      context,
    );
    return Result.ok();
  }
}
