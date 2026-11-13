import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { TermsPublishedEvent } from '@Contexts/Accounts/Domain/Terms/TermsVersion';

/**
 * Announces the administrator's publication of a version of the terms to Backoffice, which keeps the audit log (request 98): who
 * published it, when, and the version as the subject. Durable with the version, in the same transaction (the outbox).
 */
export class TermsPublishedHandler extends EventHandler<TermsPublishedEvent> {
  async execute(event: TermsPublishedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { version, by, at } = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'terms-published',
        subjectId: version,
        adminId: by,
        note: null,
        at,
      }),
      context,
    );
    return Result.ok();
  }
}
