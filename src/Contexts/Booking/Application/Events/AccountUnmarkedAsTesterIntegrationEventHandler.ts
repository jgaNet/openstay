import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountUnmarkedAsTesterIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountTesterIntegrationEvents';

import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';

/** The anti-corruption reaction to Accounts' word that an account's test mark was removed: it is an ordinary account again. */
export class AccountUnmarkedAsTesterIntegrationEventHandler extends EventHandler<AccountUnmarkedAsTesterIntegrationEvent> {
  constructor(private readonly testers: ITesters) {
    super();
  }

  async execute(event: AccountUnmarkedAsTesterIntegrationEvent): Promise<IResult<unknown>> {
    await this.testers.unmark(event.payload.accountId);
    return Result.ok();
  }
}
