import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountSuspendedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { ModerationNoticeOwing } from '@Contexts/Notifications/Domain/ModerationNotice/ModerationNoticeOwing';

/**
 * The anti-corruption reaction to Accounts' word that an administrator suspended an account (ADR 154): its holder is owed a notice, with
 * the reason given. A fact published before it carried the reason owes nothing: there is nothing to explain with.
 */
export class AccountSuspendedIntegrationEventHandler extends EventHandler<AccountSuspendedIntegrationEvent> {
  constructor(private readonly owing: ModerationNoticeOwing) {
    super();
  }

  async execute(event: AccountSuspendedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { accountId, reason, at } = event.payload;
    if (reason === undefined || at === undefined) return Result.ok();
    const owed = await this.owing.oweSuspension({
      id: `account-suspended-${accountId}-${at}`,
      kind: 'account-suspended',
      accountId,
      reason,
      at,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
