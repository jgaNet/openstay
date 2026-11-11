import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { AccountReinstatedEvent } from '@Contexts/Accounts/Domain/Account/AccountSuspension';

/**
 * Announces the administrator's decision to reinstate an account to Backoffice, which keeps the audit log (request 67): who decided,
 * when, the account, and the note as given. Durable with the reinstatement, in the same transaction (the outbox).
 */
export class AccountReinstatementDecidedHandler extends EventHandler<AccountReinstatedEvent> {
  async execute(event: AccountReinstatedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { accountId, by, note, at } = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'account-reinstated',
        subjectId: accountId,
        adminId: by,
        note,
        at,
      }),
      context,
    );
    return Result.ok();
  }
}
