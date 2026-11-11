import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ClaimRefundDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/SupportIntegrationEvents';

import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The anti-corruption reaction to Support's decision of a claim for the traveller with an amount (request 72, ADR 75): the refund the
 * decision carries is owed by the booking's payment, as a host's refund is (ADR 36). The payment caps it at what is still refundable, and
 * owes nothing when it is not paid through the provider. A claim already refunded is nothing new, so a decision heard twice refunds once.
 * It runs in a transaction of its own.
 */
export class ClaimRefundDecidedIntegrationEventHandler extends EventHandler<ClaimRefundDecidedIntegrationEvent> {
  constructor(private readonly payments: IPaymentRepository) {
    super();
  }

  async execute(event: ClaimRefundDecidedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    const payment = await this.payments.findByBooking(p.bookingId);
    if (!payment) return Result.ok();
    if (payment.refunds.some(refund => refund.claimId === p.claimId)) return Result.ok();

    const owed = payment.refundForClaim(
      { claimId: p.claimId, amount: p.amount, note: p.note, by: p.by },
      new Date(p.at),
    );
    if (owed.isFailure()) return owed;
    if (owed.data === null) return Result.ok();

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
