import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { PasswordResetRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { PasswordResetRequestedEvent } from '@Contexts/Accounts/Domain/Account/PasswordReset';

/**
 * Translates the fact an account records when a new password is asked for into Accounts' published language: Notifications hears
 * it and sends the link, a security notice that is always sent (ADR 128). Durable with the request, in the same transaction.
 */
export class PasswordResetRequestedHandler extends EventHandler<PasswordResetRequestedEvent> {
  async execute(event: PasswordResetRequestedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, token, expiresAt } = event.payload;
    publishIntegrationEvent(PasswordResetRequestedIntegrationEvent.set({ id, accountId, token, expiresAt }), context);
    return Result.ok();
  }
}
