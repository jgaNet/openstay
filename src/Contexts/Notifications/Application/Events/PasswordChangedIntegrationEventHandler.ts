import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { PasswordChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { PasswordNoticeOwing } from '@Contexts/Notifications/Domain/PasswordNotice/PasswordNoticeOwing';

/**
 * The anti-corruption reaction to Accounts' changed password: the account is owed the notice that tells it, under the change's
 * id (ADR 128). Accounts' payload is read here and nowhere else in this context.
 */
export class PasswordChangedIntegrationEventHandler extends EventHandler<PasswordChangedIntegrationEvent> {
  constructor(private readonly owing: PasswordNoticeOwing) {
    super();
  }

  async execute(event: PasswordChangedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, at } = event.payload;
    const owed = await this.owing.owe({ id, kind: 'password-changed', accountId, at });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
