import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingDeclaredPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

/**
 * The anti-corruption reaction to Payments' word that a host declared the booking paid directly (ADR 40). The booking is marked paid
 * for the lapse only, exactly as for a payment Port Ouvert verified: its status does not change, and the payment is not verified here.
 * A booking that is not there is nothing to mark.
 */
export class BookingDeclaredPaidIntegrationEventHandler extends EventHandler<BookingDeclaredPaidIntegrationEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingDeclaredPaidIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const booking = await this.bookings.findById(event.payload.bookingId);
    if (!booking) return Result.ok();

    booking.markPaid(this.clock(), 'direct');
    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    publishDomainEvents(booking, context);
    return Result.ok();
  }
}
