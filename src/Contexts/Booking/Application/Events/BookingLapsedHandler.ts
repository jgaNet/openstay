import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingLapsedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';

/** Tells other contexts, in the published language, that a booking lapsed unpaid; Booking knows nothing of who listens. */
export class BookingLapsedHandler extends EventHandler<BookingLapsedEvent> {
  async execute(event: BookingLapsedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, hostId, travellerId, checkIn, checkOut } = event.payload;
    publishIntegrationEvent(
      BookingLapsedIntegrationEvent.set({ bookingId, listingId, hostId, travellerId, checkIn, checkOut }),
      context,
    );
    return Result.ok();
  }
}
