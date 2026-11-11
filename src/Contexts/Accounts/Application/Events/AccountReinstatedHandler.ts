import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountReinstatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { AccountReinstatedEvent } from '@Contexts/Accounts/Domain/Account/AccountSuspension';

/** Translates the fact an account records when it is reinstated into Accounts' published language: Booking lists its listings again (request 66). */
export class AccountReinstatedHandler extends EventHandler<AccountReinstatedEvent> {
  async execute(event: AccountReinstatedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(AccountReinstatedIntegrationEvent.set({ accountId: event.payload.accountId }), context);
    return Result.ok();
  }
}
