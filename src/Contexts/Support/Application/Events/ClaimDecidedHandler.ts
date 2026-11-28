import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ClaimDecidedEvent } from '@Contexts/Support/Domain/Claim/ClaimEvents';

/**
 * The policy on a decided claim, for the audit log (ADR 74): the decision is said as AdministratorDecided, once, with the claim's id as the
 * subject, the administrator and the note. It is a subscriber to the fact the claim recorded, not a second handler of a command.
 */
export class ClaimDecidedHandler extends EventHandler<ClaimDecidedEvent> {
  async execute(event: ClaimDecidedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'claim-decided',
        subjectId: p.claimId,
        adminId: p.by,
        note: p.note,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
