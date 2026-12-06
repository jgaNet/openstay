import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountMarkedAsDemoIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountDemoIntegrationEvents';

import { AccountMarkedAsDemoEvent } from '@Contexts/Accounts/Domain/Account/AccountDemo';

/**
 * Translates the fact an account records when an administrator marks it as a demo account into Accounts' published language:
 * Booking hears it, marks the host's listings as examples in search, and refuses to quote, hold or book them. Durable with the mark.
 */
export class AccountMarkedAsDemoHandler extends EventHandler<AccountMarkedAsDemoEvent> {
  async execute(event: AccountMarkedAsDemoEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(AccountMarkedAsDemoIntegrationEvent.set({ accountId: event.payload.accountId }), context);
    return Result.ok();
  }
}
