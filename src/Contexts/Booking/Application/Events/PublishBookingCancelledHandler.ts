import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';

import { BookingCancelledEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

/**
 * Tells the other contexts that a confirmed booking was cancelled, and what its cancellation says is refundable, in the published words
 * of the shared kernel (ADR 35). Payments hears of it, and refunds what is refundable of the payment for the booking. The fact is durable
 * with the cancellation, and relayed after its commit.
 */
export class PublishBookingCancelledHandler extends EventHandler<BookingCancelledEvent> {
  async execute(event: BookingCancelledEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      BookingCancelledIntegrationEvent.set({
        bookingId: event.payload.bookingId,
        refundable: event.payload.refundable,
      }),
      context,
    );
    return Result.ok();
  }
}
