import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { AccountSuspendedEvent } from '@Contexts/Accounts/Domain/Account/AccountSuspension';

/**
 * Announces the administrator's decision to suspend an account to Backoffice, which keeps the audit log (request 67): who decided,
 * when, the account, and the reason as given. Durable with the suspension, in the same transaction (the outbox).
 */
export class AccountSuspensionDecidedHandler extends EventHandler<AccountSuspendedEvent> {
  async execute(event: AccountSuspendedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { accountId, by, reason, at } = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'account-suspended',
        subjectId: accountId,
        adminId: by,
        note: reason,
        at,
      }),
      context,
    );
    return Result.ok();
  }
}
