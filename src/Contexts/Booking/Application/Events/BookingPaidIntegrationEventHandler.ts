import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

/**
 * The anti-corruption reaction to Payments' word that a booking is paid: Booking keeps "paid" as a fact of its own, so that the
 * lapse stays Booking's rule. The status does not change. A booking that is not there is nothing to mark (ADR 32).
 */
export class BookingPaidIntegrationEventHandler extends EventHandler<BookingPaidIntegrationEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingPaidIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const booking = await this.bookings.findById(event.payload.bookingId);
    if (!booking) return Result.ok();

    booking.markPaid(this.clock(), 'card');
    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    publishDomainEvents(booking, context);
    return Result.ok();
  }
}
