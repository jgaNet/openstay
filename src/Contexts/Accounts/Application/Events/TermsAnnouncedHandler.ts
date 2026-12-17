import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { TermsAnnouncedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { TermsAnnouncedEvent } from '@Contexts/Accounts/Domain/Terms/TermsVersion';

/**
 * The policy on a version of the terms announced before it takes effect (terms, article 4.2): every open account is told, once, in
 * Accounts' published language, which Notifications hears to tell it in the app and by email. The accounts are the open ones that are
 * no demonstration account, read when the fact is handled; the fan-out is made durable in one transaction, all of it or none.
 */
export class TermsAnnouncedHandler extends EventHandler<TermsAnnouncedEvent> {
  constructor(private readonly accounts: IAccountQueries) {
    super();
  }

  async execute(event: TermsAnnouncedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { termsId, version, effectiveAt } = event.payload;
    for (const accountId of await this.accounts.findOpenAccountIds()) {
      publishIntegrationEvent(
        TermsAnnouncedIntegrationEvent.set({ termsId, version, accountId, effectiveAt }),
        context,
      );
    }
    return Result.ok();
  }
}
