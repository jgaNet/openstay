import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { Id, IResult, Result } from '@Architecture/Domain';

import { BookingDeclaredPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentsIntegrationEvents';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

/**
 * Payments says the host declared a booking's payment paid directly: as far as OpenStay knows the booking is paid, so it does not
 * lapse, and Booking keeps that as its own fact, as for a payment the provider took. Nothing is verified by it, and the payment shows
 * that (docs/adr/0038-direct-payment-declared-by-the-host.md). A booking it does not know is ignored; one already paid is left as it is.
 */
export class BookingDeclaredPaidIntegrationEventHandler extends EventHandler<BookingDeclaredPaidIntegrationEvent> {
  constructor(private readonly bookings: IBookingRepository) {
    super();
  }

  async execute(event: BookingDeclaredPaidIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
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
