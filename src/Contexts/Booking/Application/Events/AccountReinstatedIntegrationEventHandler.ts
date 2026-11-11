import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountReinstatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';

/**
 * The anti-corruption reaction to Accounts' word that an account was reinstated (request 66): its listings are found, quoted and
 * booked again. Nothing cancelled comes back: the stays the suspension cancelled stay cancelled.
 */
export class AccountReinstatedIntegrationEventHandler extends EventHandler<AccountReinstatedIntegrationEvent> {
  constructor(private readonly suspended: ISuspendedHosts) {
    super();
  }

  async execute(event: AccountReinstatedIntegrationEvent): Promise<IResult<unknown>> {
    await this.suspended.reinstate(event.payload.accountId);
    return Result.ok();
  }
}
