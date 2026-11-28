import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { CityTouristTaxSetEvent } from '@Contexts/Regulations/Domain/CityRules/CityRulesEvents';

/**
 * The policy on a city's tourist tax rule being set (feature 91, ADR 90): the administrator's decision is said to the audit log as
 * AdministratorDecided, once per setting, about the city in lower case, with no note. It is published through the outbox, in the same
 * transaction as the rule.
 */
export class CityTouristTaxSetHandler extends EventHandler<CityTouristTaxSetEvent> {
  async execute(event: CityTouristTaxSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'city-tourist-tax-set',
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
