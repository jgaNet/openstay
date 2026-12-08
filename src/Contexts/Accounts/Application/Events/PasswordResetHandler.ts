import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { PasswordChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { PasswordResetEvent } from '@Contexts/Accounts/Domain/Account/PasswordReset';

/**
 * Says to the other contexts that an account's password changed (ADR 128): Notifications tells the account, so that a change it
 * did not make is seen. Durable with the new password, in the same transaction.
 */
export class PasswordResetHandler extends EventHandler<PasswordResetEvent> {
  async execute(event: PasswordResetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, at } = event.payload;
    publishIntegrationEvent(PasswordChangedIntegrationEvent.set({ id, accountId, at }), context);
    return Result.ok();
  }
}
