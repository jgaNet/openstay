import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { EmailChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { PasswordNoticeOwing } from '@Contexts/Notifications/Domain/PasswordNotice/PasswordNoticeOwing';

/**
 * The anti-corruption reaction to Accounts' changed email: the address it left is owed the notice that tells it, under the change's
 * id (ADR 155). Accounts' payload is read here and nowhere else in this context.
 */
export class EmailChangedIntegrationEventHandler extends EventHandler<EmailChangedIntegrationEvent> {
  constructor(private readonly owing: PasswordNoticeOwing) {
    super();
  }

  async execute(event: EmailChangedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, previousEmail, email, at } = event.payload;
    const owed = await this.owing.owe({ id, kind: 'email-changed', accountId, previousEmail, email, at });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
