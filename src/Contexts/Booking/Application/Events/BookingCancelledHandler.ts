import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingCancelledEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact a booking records when it is cancelled into Booking's published language: Payments hears what the cancellation
 * owes back, and refunds it (ADR 35). It runs in a transaction of its own, and the integration event is durable with it.
 */
export class BookingCancelledHandler extends EventHandler<BookingCancelledEvent> {
  async execute(event: BookingCancelledEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      BookingCancelledIntegrationEvent.set({
        bookingId: event.payload.bookingId,
        travellerId: event.payload.travellerId,
        by: event.payload.by,
        refundable: event.payload.refundable,
        cancelledAt: event.payload.cancelledAt,
      }),
      context,
    );
    return Result.ok();
  }
}
