import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountReinstatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { ModerationNoticeOwing } from '@Contexts/Notifications/Domain/ModerationNotice/ModerationNoticeOwing';

/**
 * The anti-corruption reaction to Accounts' word that an administrator reinstated an account (ADR 154): its holder is owed a notice, with
 * the note. A fact published before it carried the note owes nothing.
 */
export class AccountReinstatedIntegrationEventHandler extends EventHandler<AccountReinstatedIntegrationEvent> {
  constructor(private readonly owing: ModerationNoticeOwing) {
    super();
  }

  async execute(event: AccountReinstatedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { accountId, note, at } = event.payload;
    if (note === undefined || at === undefined) return Result.ok();
    const owed = await this.owing.oweSuspension({
      id: `account-reinstated-${accountId}-${at}`,
      kind: 'account-reinstated',
      accountId,
      reason: note,
      at,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
