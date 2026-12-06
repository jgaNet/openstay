import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ArrivalConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The anti-corruption reaction to Booking's word that a stay's arrival is settled, confirmed or presumed (ADR 118): the host's payout of
 * the booking's payment is released, and the payout sweep pays it from then on unless a claim holds it.
 * A booking with no payment is nothing to do; the same word heard twice changes nothing. It runs in a transaction of its own.
 */
export class ArrivalConfirmedIntegrationEventHandler extends EventHandler<ArrivalConfirmedIntegrationEvent> {
  constructor(private readonly payments: IPaymentRepository) {
    super();
  }

  async execute(event: ArrivalConfirmedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const payment = await this.payments.findByBooking(event.payload.bookingId);
    if (!payment) return Result.ok();

    payment.release(event.payload.presumed, new Date(event.payload.at));
    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
