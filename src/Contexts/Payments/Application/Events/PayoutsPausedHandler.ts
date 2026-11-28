import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { PayoutsPausedEvent } from '@Contexts/Payments/Domain/PayoutPause/PayoutPauseEvents';

/**
 * The policy on the payouts being paused (feature 100): the administrator's decision is said to the audit log as AdministratorDecided,
 * once per decision, about the subject `payouts`, with the reason as the note. It is published through the outbox, in the same
 * transaction as the pause.
 */
export class PayoutsPausedHandler extends EventHandler<PayoutsPausedEvent> {
  async execute(event: PayoutsPausedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'payouts-paused',
        subjectId: 'payouts',
        adminId: p.adminId,
        note: p.reason,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
