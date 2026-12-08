import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { PasswordResetRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { PasswordNoticeOwing } from '@Contexts/Notifications/Domain/PasswordNotice/PasswordNoticeOwing';

/**
 * The anti-corruption reaction to Accounts' request for a new password: the account is owed the notice that carries the link,
 * under the request's id (ADR 128). Accounts' payload is read here and nowhere else in this context.
 */
export class PasswordResetRequestedIntegrationEventHandler extends EventHandler<PasswordResetRequestedIntegrationEvent> {
  constructor(private readonly owing: PasswordNoticeOwing) {
    super();
  }

  async execute(event: PasswordResetRequestedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, token, expiresAt } = event.payload;
    const owed = await this.owing.owe({ id, kind: 'password-reset', accountId, token, expiresAt });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
