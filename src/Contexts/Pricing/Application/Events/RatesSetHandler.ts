import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { RatesSetEvent } from '@Contexts/Pricing/Domain/ExchangeRates/ExchangeRatesEvents';

/**
 * The policy on the exchange rates being set (feature 88): the administrator's decision is said to the audit log as AdministratorDecided,
 * once per setting, about the subject `rates`, with no note. It is published through the outbox, in the same transaction as the rates.
 */
export class RatesSetHandler extends EventHandler<RatesSetEvent> {
  async execute(event: RatesSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'rates-set',
        subjectId: 'rates',
        adminId: p.adminId,
        note: null,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
