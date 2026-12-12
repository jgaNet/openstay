import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ClaimOpenedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/SupportIntegrationEvents';

import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The anti-corruption reaction to Support's word that a claim was opened on a booking (ADR 118): the host's payout of its payment is held
 * until the claim is decided. A payout already paid is not taken back: a refund the decision owes is the platform's, as before.
 * A damage claim against a venue's deposit holds the deposit, not the payout (the event-venues storm). A booking with no payment is nothing to do; the same word heard twice changes nothing. It runs in a transaction of its own.
 */
export class ClaimOpenedIntegrationEventHandler extends EventHandler<ClaimOpenedIntegrationEvent> {
  constructor(private readonly payments: IPaymentRepository) {
    super();
  }

  async execute(event: ClaimOpenedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (event.payload.kind === 'damage') return Result.ok();
    const payment = await this.payments.findByBooking(event.payload.bookingId);
    if (!payment) return Result.ok();

    payment.holdForClaim(event.payload.claimId);
    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
