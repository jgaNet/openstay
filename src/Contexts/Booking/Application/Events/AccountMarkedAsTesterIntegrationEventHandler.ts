import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountMarkedAsTesterIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountTesterIntegrationEvents';

import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';

/**
 * The anti-corruption reaction to Accounts' word that an account was marked as a test account (ADR 212): from now on its listings are
 * found and booked by test accounts only, and it books test listings only. Nothing already booked is touched. A word delivered twice
 * marks the account once.
 */
export class AccountMarkedAsTesterIntegrationEventHandler extends EventHandler<AccountMarkedAsTesterIntegrationEvent> {
  constructor(private readonly testers: ITesters) {
    super();
  }

  async execute(event: AccountMarkedAsTesterIntegrationEvent): Promise<IResult<unknown>> {
    await this.testers.mark(event.payload.accountId);
    return Result.ok();
  }
}
