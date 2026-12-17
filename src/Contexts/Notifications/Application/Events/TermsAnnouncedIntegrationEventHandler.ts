import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { TermsAnnouncedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { TermsNoticeOwing } from '@Contexts/Notifications/Domain/TermsNotice/TermsNoticeOwing';

/**
 * The anti-corruption reaction to Accounts' word that a new version of the terms was announced to an account (terms, article 4.2): the
 * account is owed the notice that tells it which version takes effect, and when. Accounts' payload is read here and nowhere else in this
 * context.
 */
export class TermsAnnouncedIntegrationEventHandler extends EventHandler<TermsAnnouncedIntegrationEvent> {
  constructor(private readonly owing: TermsNoticeOwing) {
    super();
  }

  async execute(event: TermsAnnouncedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { termsId, version, accountId, effectiveAt } = event.payload;
    const owed = await this.owing.owe({
      id: `terms-${termsId}-${accountId}`,
      kind: 'terms-announced',
      accountId,
      termsVersion: version,
      effectiveAt,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
