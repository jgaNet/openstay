import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ClaimRefundDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/SupportIntegrationEvents';

import { ClaimDecidedEvent } from '@Contexts/Support/Domain/Claim/ClaimEvents';

/**
 * The policy on a decided claim, for the money (request 72, ADR 75): a decision for the traveller that has an amount is said to Payments as
 * ClaimRefundDecided, which Payments refunds as it refunds a host's refund, and only if the booking was paid through the provider. Every
 * other decision moves nothing and is said to no one. It is a subscriber to the fact the claim recorded, as the audit policy is.
 */
export class ClaimRefundDecidedHandler extends EventHandler<ClaimDecidedEvent> {
  async execute(event: ClaimDecidedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    if (p.kind === 'damage' || p.outcome !== 'traveller' || p.amount === null) return Result.ok();
    publishIntegrationEvent(
      ClaimRefundDecidedIntegrationEvent.set({
        claimId: p.claimId,
        bookingId: p.bookingId,
        amount: p.amount,
        by: p.by,
        note: p.note,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
