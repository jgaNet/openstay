import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { EmailVerificationRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { EmailVerificationRequestedEvent } from '@Contexts/Accounts/Domain/Account/EmailVerification';

/**
 * Translates the fact an account records when it asks for a code into Accounts' published language: Notifications hears it and
 * sends the code to the address as a security notice, which is always sent (request 76). Durable with the request, in the same transaction.
 */
export class EmailVerificationRequestedHandler extends EventHandler<EmailVerificationRequestedEvent> {
  async execute(event: EmailVerificationRequestedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, email, code } = event.payload;
    publishIntegrationEvent(EmailVerificationRequestedIntegrationEvent.set({ id, accountId, email, code }), context);
    return Result.ok();
  }
}
