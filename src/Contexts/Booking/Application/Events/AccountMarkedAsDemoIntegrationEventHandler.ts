import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountMarkedAsDemoIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountDemoIntegrationEvents';

import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';

/**
 * The anti-corruption reaction to Accounts' word that a host's account was marked as a demo account: its listings stay in search,
 * marked as examples, and are quoted, held or booked by nobody from now on. Nothing already booked is touched. A word delivered
 * twice marks the host once.
 */
export class AccountMarkedAsDemoIntegrationEventHandler extends EventHandler<AccountMarkedAsDemoIntegrationEvent> {
  constructor(private readonly demoHosts: IDemoHosts) {
    super();
  }

  async execute(event: AccountMarkedAsDemoIntegrationEvent): Promise<IResult<unknown>> {
    await this.demoHosts.mark(event.payload.accountId);
    return Result.ok();
  }
}
