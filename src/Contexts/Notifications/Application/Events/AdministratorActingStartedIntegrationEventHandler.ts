import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorActingStartedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ActingIntegrationEvents';

import { ActingNoticeOwing } from '@Contexts/Notifications/Domain/ActingNotice/ActingNoticeOwing';

/**
 * The anti-corruption reaction to Accounts' start of an administrator acting on an account (ADR 124): the account is owed the notice
 * that tells it, under the session's id. Accounts' payload is read here and nowhere else in this context.
 */
export class AdministratorActingStartedIntegrationEventHandler extends EventHandler<AdministratorActingStartedIntegrationEvent> {
  constructor(private readonly owing: ActingNoticeOwing) {
    super();
  }

  async execute(
    event: AdministratorActingStartedIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const owed = await this.owing.owe({
      id: event.payload.id,
      kind: 'administrator-acting',
      accountId: event.payload.accountId,
      startedAt: event.payload.startedAt,
      endsAt: event.payload.endsAt,
      reason: event.payload.reason,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
