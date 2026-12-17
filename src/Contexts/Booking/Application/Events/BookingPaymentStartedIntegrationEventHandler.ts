import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingPaymentStartedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';

/**
 * The anti-corruption reaction to Payments' word that the traveller started paying a booking at the provider: the booking holds its
 * lapse while the payment is under way, when it was started before the deadline, the lapse staying Booking's own rule. The hold keeps
 * the id Payments gave the payment. A booking that is not there is nothing to hold.
 */
export class BookingPaymentStartedIntegrationEventHandler extends EventHandler<BookingPaymentStartedIntegrationEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingPaymentStartedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const booking = await this.bookings.findById(event.payload.bookingId);
    if (!booking) return Result.ok();

    booking.holdLapseWhilePaying(event.payload.paymentId, new Date(event.payload.startedAt), this.clock());
    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    publishDomainEvents(booking, context);
    return Result.ok();
  }
}
