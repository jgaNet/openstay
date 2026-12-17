import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingLapsedEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact a booking records when it lapses into Booking's published language: Payments hears of it, and refunds a
 * payment that succeeds for it later (ADR 34); Notifications tells the host (the payment-deadline storm). It runs in a transaction of its own, and the integration event is durable with it.
 */
export class BookingLapsedHandler extends EventHandler<BookingLapsedEvent> {
  async execute(event: BookingLapsedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, travellerId, hostId } = event.payload;
    publishIntegrationEvent(BookingLapsedIntegrationEvent.set({ bookingId, travellerId, hostId }), context);
    return Result.ok();
  }
}
