import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { AccountClosedEvent } from '@Contexts/Accounts/Domain/Account/AccountClosed';

/**
 * Translates the fact an account records when it closes into Accounts' published language: Listings and Booking hear that the
 * account closed, and each acts on its own part of it (ADR 52). It runs in a transaction of its own, and the integration event is
 * durable with it.
 */
export class AccountClosedHandler extends EventHandler<AccountClosedEvent> {
  async execute(event: AccountClosedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(AccountClosedIntegrationEvent.set({ accountId: event.payload.accountId }), context);
    return Result.ok();
  }
}
