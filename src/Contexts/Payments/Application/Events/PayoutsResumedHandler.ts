import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { PayoutsResumedEvent } from '@Contexts/Payments/Domain/PayoutPause/PayoutPauseEvents';

/**
 * The policy on the payouts being resumed (feature 100): the administrator's decision is said to the audit log as AdministratorDecided,
 * once per decision, about the subject `payouts`, with no note. It is published through the outbox, in the same
 * transaction as the pause.
 */
export class PayoutsResumedHandler extends EventHandler<PayoutsResumedEvent> {
  async execute(event: PayoutsResumedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'payouts-resumed',
        subjectId: 'payouts',
        adminId: p.adminId,
        note: null,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
