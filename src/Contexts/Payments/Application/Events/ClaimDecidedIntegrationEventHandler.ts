import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ClaimDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/SupportIntegrationEvents';

import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The anti-corruption reaction to Support's word that a claim was decided, whatever the outcome (ADR 118): the hold the claim put on the
 * host's payout is lifted. A refund the decision owes is ClaimRefundDecided's, heard apart.
 * A booking with no payment is nothing to do; the same word heard twice changes nothing. It runs in a transaction of its own.
 */
export class ClaimDecidedIntegrationEventHandler extends EventHandler<ClaimDecidedIntegrationEvent> {
  constructor(private readonly payments: IPaymentRepository) {
    super();
  }

  async execute(event: ClaimDecidedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const payment = await this.payments.findByBooking(event.payload.bookingId);
    if (!payment) return Result.ok();

    payment.liftClaimHold(event.payload.claimId);
    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
