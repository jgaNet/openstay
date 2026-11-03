import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { BookingDeclaredPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { IBookings } from '@Contexts/Booking/Application/Ports/IBookings';

/**
 * Keeps "paid" as Booking's own fact when the host declares the booking's total paid directly (feature 36), so the booking stops its
 * lapse as it does for a paid one. It is the same fact as a verified payment for Booking, and Payments alone says which it is. A booking
 * this context does not hold is nothing to mark, and marking it twice is nothing.
 */
export class MarkBookingDeclaredPaidHandler extends EventHandler<BookingDeclaredPaidIntegrationEvent> {
  constructor(private bookings: IBookings) {
    super();
  }

  async execute(event: BookingDeclaredPaidIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const booking = await this.bookings.load(event.payload.bookingId);
    if (!booking) return Result.ok();

    const marked = booking.markPaid();
    if (marked.isFailure()) return marked;

    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;
    publishDomainEvents(booking, context);
    return Result.ok();
  }
}
