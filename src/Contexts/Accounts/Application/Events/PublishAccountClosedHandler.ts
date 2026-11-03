import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { AccountClosedEvent } from '@Contexts/Accounts/Domain/Events/AccountClosedEvent';

/**
 * Tells the other contexts that an account closed, in the published words of the shared kernel (feature 50). Listings and Booking
 * hear of it and forget what they hold of the account; the fact is durable with the removal, and relayed after its commit (ADR 54).
 */
export class PublishAccountClosedHandler extends EventHandler<AccountClosedEvent> {
  async execute(event: AccountClosedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(AccountClosedIntegrationEvent.set({ accountId: event.payload.accountId }), context);
    return Result.ok();
  }
}
