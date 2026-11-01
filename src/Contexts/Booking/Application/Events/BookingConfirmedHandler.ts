import { Result } from '@Architecture/Domain';
import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingConfirmedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';

/** Tells other contexts, in Booking's public words, that a booking was confirmed at once (ADR 9). */
export class BookingConfirmedHandler extends EventHandler<BookingConfirmedEvent> {
  async execute({ payload }: BookingConfirmedEvent, context: ExecutionContext) {
    const { bookingId, hostId, travellerId, listingId, checkIn, checkOut } = payload;
    publishIntegrationEvent(
      BookingConfirmedIntegrationEvent.set({ bookingId, hostId, travellerId, listingId, checkIn, checkOut }),
      context,
    );
    return Result.ok();
  }
}
