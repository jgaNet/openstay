import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { Id, IResult, Result } from '@Architecture/Domain';

import { BookingPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentsIntegrationEvents';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

/**
 * Payments says a booking was paid: Booking keeps "paid" as its own fact, which its dates and its lapse respect. A booking it
 * does not know is ignored; a booking already paid is left as it is.
 */
export class BookingPaidIntegrationEventHandler extends EventHandler<BookingPaidIntegrationEvent> {
  constructor(private readonly bookings: IBookingRepository) {
    super();
  }

  async execute(event: BookingPaidIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const booking = await this.bookings.findById(new Id(event.payload.bookingId));
    if (!booking) return Result.ok();

    const marked = booking.markPaid();
    if (marked.isFailure()) return marked;

    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    publishDomainEvents(booking, context);
    return Result.ok();
  }
}
