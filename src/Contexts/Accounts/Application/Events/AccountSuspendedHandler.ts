import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountSuspendedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { AccountSuspendedEvent } from '@Contexts/Accounts/Domain/Account/AccountSuspension';

/**
 * Translates the fact an account records when an administrator suspends it into Accounts' published language: Booking hears
 * it and cancels the host's stays to come, and keeps its listings out of search (request 66). Durable with the suspension.
 */
export class AccountSuspendedHandler extends EventHandler<AccountSuspendedEvent> {
  async execute(event: AccountSuspendedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(AccountSuspendedIntegrationEvent.set({ accountId: event.payload.accountId }), context);
    return Result.ok();
  }
}
