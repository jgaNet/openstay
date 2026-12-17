import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingPaymentFailedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

/**
 * The anti-corruption reaction to Payments' word that a booking's payment under way failed: the lapse the payment held resumes under
 * the booking's original deadline, and a booking past it lapses at the next sweep. A booking that is not there, or whose lapse the
 * payment did not hold, is nothing to resume.
 */
export class BookingPaymentFailedIntegrationEventHandler extends EventHandler<BookingPaymentFailedIntegrationEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingPaymentFailedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const booking = await this.bookings.findById(event.payload.bookingId);
    if (!booking) return Result.ok();

    booking.resumeLapse(event.payload.paymentId, this.clock());
    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    publishDomainEvents(booking, context);
    return Result.ok();
  }
}
