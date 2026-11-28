import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { RunningCostsSetEvent } from '@Contexts/Sustainability/Domain/Transparency/RunningCostsEvents';

/**
 * The policy on a month's running costs being entered (feature 82, ADR 83): the administrator's decision is said to the audit log as
 * AdministratorDecided, once per entry, about the month, with no note. It is published through the outbox, in the same transaction as the costs.
 */
export class RunningCostsSetHandler extends EventHandler<RunningCostsSetEvent> {
  async execute(event: RunningCostsSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'running-costs-set',
        subjectId: p.month,
        adminId: p.adminId,
        note: null,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
