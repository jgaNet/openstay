import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountSuspendedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { AccountSuspendedEvent } from '@Contexts/Accounts/Domain/Account/AccountSuspension';

/**
 * Translates the fact an account records when an administrator suspends it into Accounts' published language: Booking hears
 * it and cancels the host's stays to come, and keeps its listings out of search (request 66); Notifications tells the holder, with
 * the reason (ADR 154). Durable with the suspension.
 */
export class AccountSuspendedHandler extends EventHandler<AccountSuspendedEvent> {
  async execute(event: AccountSuspendedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { accountId, reason, at } = event.payload;
    publishIntegrationEvent(AccountSuspendedIntegrationEvent.set({ accountId, reason, at }), context);
    return Result.ok();
  }
}
