import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';

import { BookingLapsedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { BookingLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

/**
 * Tells the other contexts that a booking lapsed, in the published words of the shared kernel (ADR 34). Payments hears of it, and
 * refunds a payment that succeeds for the booking afterwards. The fact is durable with the lapse, and relayed after its commit.
 */
export class PublishBookingLapsedHandler extends EventHandler<BookingLapsedEvent> {
  async execute(event: BookingLapsedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(BookingLapsedIntegrationEvent.set({ bookingId: event.payload.bookingId }), context);
    return Result.ok();
  }
}
