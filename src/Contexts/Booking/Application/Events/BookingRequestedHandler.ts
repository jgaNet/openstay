import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingRequestedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';

/** Tells other contexts, in the published language, that a booking was requested; Booking knows nothing of who listens. */
export class BookingRequestedHandler extends EventHandler<BookingRequestedEvent> {
  async execute(event: BookingRequestedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, hostId, travellerId, checkIn, checkOut } = event.payload;
    publishIntegrationEvent(
      BookingRequestedIntegrationEvent.set({ bookingId, listingId, hostId, travellerId, checkIn, checkOut }),
      context,
    );
    return Result.ok();
  }
}
