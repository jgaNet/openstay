import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingDatesChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingDatesChangedEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Tells Payments what a moved booking owes now: the total of its new stay. The host is not told (ADR 22); the payment, if it is
 * still due, follows the new total (ADR 32).
 */
export class BookingDatesChangedHandler extends EventHandler<BookingDatesChangedEvent> {
  async execute(event: BookingDatesChangedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      BookingDatesChangedIntegrationEvent.set({
        bookingId: event.payload.bookingId,
        checkIn: event.payload.checkIn,
        checkOut: event.payload.checkOut,
        touristTax: event.payload.touristTax,
        cardFee: event.payload.cardFee,
        total: event.payload.total,
      }),
      context,
    );
    return Result.ok();
  }
}
