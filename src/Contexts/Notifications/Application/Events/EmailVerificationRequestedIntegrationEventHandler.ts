import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { EmailVerificationRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { EmailVerificationNoticeOwing } from '@Contexts/Notifications/Domain/EmailVerificationNotice/EmailVerificationNoticeOwing';

/**
 * The anti-corruption reaction to Accounts' code for an email: the account is owed the notice that carries the code, under the
 * request's id. Accounts' payload is read here and nowhere else in this context.
 */
export class EmailVerificationRequestedIntegrationEventHandler extends EventHandler<EmailVerificationRequestedIntegrationEvent> {
  constructor(private readonly owing: EmailVerificationNoticeOwing) {
    super();
  }

  async execute(
    event: EmailVerificationRequestedIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const owed = await this.owing.owe({
      id: event.payload.id,
      kind: 'email-verification',
      accountId: event.payload.accountId,
      email: event.payload.email,
      code: event.payload.code,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
