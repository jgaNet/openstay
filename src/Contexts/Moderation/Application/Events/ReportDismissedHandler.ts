import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ReportDismissedEvent } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseEvents';

/**
 * The policy on a dismissal (feature 67): the administrator's decision is said to the audit log as AdministratorDecided, once per
 * decision, with the subject, the administrator, the note and the time. The decision closed every open report of the subject, so it is
 * one announcement whatever the number of reports.
 */
export class ReportDismissedHandler extends EventHandler<ReportDismissedEvent> {
  async execute(event: ReportDismissedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'report-dismissed',
        subjectId: p.subjectId,
        adminId: p.closedBy,
        note: p.note,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
