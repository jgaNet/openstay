import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountReinstatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { AccountReinstatedEvent } from '@Contexts/Accounts/Domain/Account/AccountSuspension';

/**
 * Translates the fact an account records when it is reinstated into Accounts' published language: Booking lists its listings again
 * (request 66), and Notifications tells the holder, with the note (ADR 154).
 */
export class AccountReinstatedHandler extends EventHandler<AccountReinstatedEvent> {
  async execute(event: AccountReinstatedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { accountId, note, at } = event.payload;
    publishIntegrationEvent(AccountReinstatedIntegrationEvent.set({ accountId, note, at }), context);
    return Result.ok();
  }
}
