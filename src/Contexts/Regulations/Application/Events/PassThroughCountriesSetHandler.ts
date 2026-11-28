import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { PassThroughCountriesSetEvent } from '@Contexts/Regulations/Domain/PassThroughCountries/PassThroughCountriesEvents';

/**
 * The policy on the pass-through countries being set (feature 90): the administrator's decision is said to the audit log as
 * AdministratorDecided, once per setting, about `fee-pass-through`, with no note. It is published through the outbox, in the same
 * transaction as the list.
 */
export class PassThroughCountriesSetHandler extends EventHandler<PassThroughCountriesSetEvent> {
  async execute(event: PassThroughCountriesSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'fee-pass-through-set',
        subjectId: 'fee-pass-through',
        adminId: p.adminId,
        note: null,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
