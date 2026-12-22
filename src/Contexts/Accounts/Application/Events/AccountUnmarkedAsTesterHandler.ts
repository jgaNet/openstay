import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountUnmarkedAsTesterIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountTesterIntegrationEvents';

import { AccountUnmarkedAsTesterEvent } from '@Contexts/Accounts/Domain/Account/AccountTester';

/** Translates the removal of an account's test mark into Accounts' published language: Booking treats the account as an ordinary one again. */
export class AccountUnmarkedAsTesterHandler extends EventHandler<AccountUnmarkedAsTesterEvent> {
  async execute(event: AccountUnmarkedAsTesterEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      AccountUnmarkedAsTesterIntegrationEvent.set({ accountId: event.payload.accountId }),
      context,
    );
    return Result.ok();
  }
}
