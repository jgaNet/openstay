import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountWelcomedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { WelcomeNoticeOwing } from '@Contexts/Notifications/Domain/WelcomeNotice/WelcomeNoticeOwing';

/**
 * The anti-corruption reaction to Accounts' welcome stamp: the account is owed the welcome email, under the stamping's id (ADR 145).
 * Accounts' payload is read here and nowhere else in this context.
 */
export class AccountWelcomedIntegrationEventHandler extends EventHandler<AccountWelcomedIntegrationEvent> {
  constructor(private readonly owing: WelcomeNoticeOwing) {
    super();
  }

  async execute(event: AccountWelcomedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, on } = event.payload;
    const owed = await this.owing.owe({ id, kind: 'welcome', accountId, on });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
