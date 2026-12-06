import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountUnmarkedAsDemoIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountDemoIntegrationEvents';

import { AccountUnmarkedAsDemoEvent } from '@Contexts/Accounts/Domain/Account/AccountDemo';

/** Translates the removal of an account's demo mark into Accounts' published language: Booking books its listings again. */
export class AccountUnmarkedAsDemoHandler extends EventHandler<AccountUnmarkedAsDemoEvent> {
  async execute(event: AccountUnmarkedAsDemoEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(AccountUnmarkedAsDemoIntegrationEvent.set({ accountId: event.payload.accountId }), context);
    return Result.ok();
  }
}
