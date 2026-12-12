import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ClaimOpenedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/SupportIntegrationEvents';

import { ClaimOpenedEvent } from '@Contexts/Support/Domain/Claim/ClaimEvents';

/**
 * The policy on an opened claim, for the money (feature arrival-held-payout): it is said to Payments as ClaimOpened, which holds the
 * booking's payout until the claim is decided (ADR 118), or, for a damage claim, the venue's deposit (the event-venues storm). It runs in a transaction of its own, and the integration event is durable with it.
 */
export class ClaimOpenedHandler extends EventHandler<ClaimOpenedEvent> {
  async execute(event: ClaimOpenedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { claimId, bookingId, kind, openedBy, at } = event.payload;
    publishIntegrationEvent(ClaimOpenedIntegrationEvent.set({ claimId, bookingId, openedBy, at, kind }), context);
    return Result.ok();
  }
}
