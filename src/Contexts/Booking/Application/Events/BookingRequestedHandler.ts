import { Result } from '@Architecture/Domain';
import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { BookingRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingRequestedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';

/** Tells other contexts, in Booking's public words, that a traveller asked to book (ADR 9). */
export class BookingRequestedHandler extends EventHandler<BookingRequestedEvent> {
  async execute({ payload }: BookingRequestedEvent, context: ExecutionContext) {
    const { bookingId, hostId, travellerId, listingId, checkIn, checkOut, expiresAt } = payload;
    publishIntegrationEvent(
      BookingRequestedIntegrationEvent.set({ bookingId, hostId, travellerId, listingId, checkIn, checkOut, expiresAt }),
      context,
    );
    return Result.ok();
  }
}
