import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { BookingPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { IBookings } from '@Contexts/Booking/Application/Ports/IBookings';

/**
 * Keeps "paid" as Booking's own fact when Payments says the booking is paid (ADR 32). The status does not change: a booking that
 * is paid still lapses by Booking's rules. A booking this context does not hold is nothing to mark, and marking it twice is nothing.
 */
export class MarkBookingPaidHandler extends EventHandler<BookingPaidIntegrationEvent> {
  constructor(private bookings: IBookings) {
    super();
  }

  async execute(event: BookingPaidIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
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
