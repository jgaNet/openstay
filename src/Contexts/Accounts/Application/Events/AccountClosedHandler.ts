import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountsIntegrationEvents';

import { AccountClosedEvent } from '@Contexts/Accounts/Domain/Account/Events/AccountEvents';

/** Tells the other contexts, in the published language, that an account closed; Accounts knows nothing of who listens. */
export class AccountClosedHandler extends EventHandler<AccountClosedEvent> {
  async execute(event: AccountClosedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(AccountClosedIntegrationEvent.set({ accountId: event.payload.accountId }), context);
    return Result.ok();
  }
}
