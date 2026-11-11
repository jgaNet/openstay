import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ReportUpheldIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ReportUpheldEvent } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseEvents';

/**
 * The policy on the decision an administrator made (ADR 67): an upheld report is said to the other contexts once per subject, as
 * ReportUpheld, in Moderation's words. Listings suspends the listing, Reviews removes the review and Messaging hides the message,
 * each in its own words. The decision is one event whatever the number of reports it closed, so the consumers see the subject once.
 */
export class ReportUpheldHandler extends EventHandler<ReportUpheldEvent> {
  async execute(event: ReportUpheldEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      ReportUpheldIntegrationEvent.set({ reportId: p.reportId, kind: p.kind, subjectId: p.subjectId }),
      context,
    );
    return Result.ok();
  }
}
