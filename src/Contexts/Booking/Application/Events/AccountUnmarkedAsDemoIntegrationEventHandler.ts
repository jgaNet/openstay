import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountUnmarkedAsDemoIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountDemoIntegrationEvents';

import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';

/** The anti-corruption reaction to Accounts' word that an account's demo mark was removed: its listings are booked again. */
export class AccountUnmarkedAsDemoIntegrationEventHandler extends EventHandler<AccountUnmarkedAsDemoIntegrationEvent> {
  constructor(private readonly demoHosts: IDemoHosts) {
    super();
  }

  async execute(event: AccountUnmarkedAsDemoIntegrationEvent): Promise<IResult<unknown>> {
    await this.demoHosts.unmark(event.payload.accountId);
    return Result.ok();
  }
}
