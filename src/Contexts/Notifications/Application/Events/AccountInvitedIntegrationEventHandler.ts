import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountInvitedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountInvitationIntegrationEvents';

import { PasswordNoticeOwing } from '@Contexts/Notifications/Domain/PasswordNotice/PasswordNoticeOwing';

/**
 * The anti-corruption reaction to an account invited to a trip (ADR 237): the account is owed the invitation's email, with its
 * temporary password when it has one, under the invitation's id. Accounts' payload is read here and nowhere else in this context.
 */
export class AccountInvitedIntegrationEventHandler extends EventHandler<AccountInvitedIntegrationEvent> {
  constructor(private readonly owing: PasswordNoticeOwing) {
    super();
  }

  async execute(event: AccountInvitedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, invitedByName, tripName, invitationUrl, temporaryPassword, expiresAt } = event.payload;
    const owed = await this.owing.owe({
      id,
      kind: 'trip-invitation',
      accountId,
      invitedByName,
      tripName,
      invitationUrl,
      temporaryPassword: temporaryPassword ?? null,
      expiresAt: expiresAt ?? null,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
