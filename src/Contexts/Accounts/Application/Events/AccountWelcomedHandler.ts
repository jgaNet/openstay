import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountWelcomedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { AccountWelcomedEvent } from '@Contexts/Accounts/Domain/Account/AccountWelcome';

/**
 * Translates the welcome stamp an account was given into Accounts' published language: Notifications hears it and sends the welcome
 * email (ADR 145). Durable with the stamp, in the same transaction.
 */
export class AccountWelcomedHandler extends EventHandler<AccountWelcomedEvent> {
  async execute(event: AccountWelcomedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, on } = event.payload;
    publishIntegrationEvent(AccountWelcomedIntegrationEvent.set({ id, accountId, on }), context);
    return Result.ok();
  }
}
