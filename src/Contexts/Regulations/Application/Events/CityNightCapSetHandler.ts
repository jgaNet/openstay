import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { CityNightCapSetEvent } from '@Contexts/Regulations/Domain/CityRules/CityRulesEvents';

/**
 * The policy on a city's night cap being set (feature 93, ADR 92): the administrator's decision is said to the audit log as
 * AdministratorDecided, once per setting, about the city in lower case, with no note. It is published through the outbox, in the same
 * transaction as the cap.
 */
export class CityNightCapSetHandler extends EventHandler<CityNightCapSetEvent> {
  async execute(event: CityNightCapSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'city-night-cap-set',
        subjectId: p.city,
        adminId: p.adminId,
        note: null,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
