import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { DepositCaptureDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DepositIntegrationEvents';

import { ClaimDecidedEvent } from '@Contexts/Support/Domain/Claim/ClaimEvents';

/**
 * The policy on a decided damage claim, for the deposit (the event-venues storm): the decision is said to Payments as DepositCaptureDecided,
 * with what is taken from the deposit for the host — the amount decided for the host, nothing for a claim rejected or decided for the
 * traveller, which lets the whole deposit go. A claim on a stay is said to no one here.
 */
export class DepositCaptureDecidedHandler extends EventHandler<ClaimDecidedEvent> {
  async execute(event: ClaimDecidedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    if (p.kind !== 'damage') return Result.ok();
    publishIntegrationEvent(
      DepositCaptureDecidedIntegrationEvent.set({
        claimId: p.claimId,
        bookingId: p.bookingId,
        amount: p.outcome === 'host' ? (p.amount ?? 0) : 0,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
