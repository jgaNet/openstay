import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { EmailChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { EmailChangedEvent } from '@Contexts/Accounts/Domain/Account/EmailVerification';

/**
 * Says to the other contexts that an account changed its email (ADR 155): Notifications tells the address it left, so that a change
 * its owner did not make is seen. Durable with the new address, in the same transaction.
 */
export class EmailChangedHandler extends EventHandler<EmailChangedEvent> {
  async execute(event: EmailChangedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, previousEmail, email, at } = event.payload;
    publishIntegrationEvent(EmailChangedIntegrationEvent.set({ id, accountId, previousEmail, email, at }), context);
    return Result.ok();
  }
}
