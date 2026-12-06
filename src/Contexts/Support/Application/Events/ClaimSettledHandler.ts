import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ClaimDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/SupportIntegrationEvents';

import { ClaimDecidedEvent } from '@Contexts/Support/Domain/Claim/ClaimEvents';

/**
 * The policy on a decided claim, for the payout (feature arrival-held-payout): every decision is said to Payments as ClaimDecided, which
 * lifts the hold the claim put on the booking's payout (ADR 118). A subscriber to the fact the claim recorded, as the audit and the
 * refund policies are.
 */
export class ClaimSettledHandler extends EventHandler<ClaimDecidedEvent> {
  async execute(event: ClaimDecidedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { claimId, bookingId, outcome, at } = event.payload;
    publishIntegrationEvent(ClaimDecidedIntegrationEvent.set({ claimId, bookingId, outcome, at }), context);
    return Result.ok();
  }
}
