import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountInvitedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountInvitationIntegrationEvents';

import { AccountInvitedEvent } from '@Contexts/Accounts/Domain/Account/TemporaryPassword';

/**
 * Translates the invitation an account records into Accounts' published language (ADR 237): Notifications hears it and sends the
 * email, with the temporary password when there is one. Durable with the account, in the same transaction.
 */
export class AccountInvitedHandler extends EventHandler<AccountInvitedEvent> {
  async execute(event: AccountInvitedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, invitedBy, invitedByName, tripName, invitationUrl, temporaryPassword, expiresAt } =
      event.payload;
    publishIntegrationEvent(
      AccountInvitedIntegrationEvent.set({
        id,
        accountId,
        invitedBy,
        invitedByName,
        tripName,
        invitationUrl,
        temporaryPassword,
        expiresAt,
      }),
      context,
    );
    return Result.ok();
  }
}
