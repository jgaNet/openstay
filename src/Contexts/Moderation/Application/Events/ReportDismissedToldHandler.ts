import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ModerationDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ReportDismissedEvent } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseEvents';

/**
 * The policy that tells a dismissal to the people it concerns (ADR 154): said once as ModerationDecided. A dismissed decision cannot be
 * appealed, so it has no last day.
 */
export class ReportDismissedToldHandler extends EventHandler<ReportDismissedEvent> {
  async execute(event: ReportDismissedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      ModerationDecidedIntegrationEvent.set({
        reportId: p.reportId,
        kind: p.kind,
        subjectId: p.subjectId,
        outcome: 'dismissed',
        ownerId: p.ownerId,
        reporterIds: p.reporterIds,
        note: p.note,
        at: p.at,
        appealUntil: null,
      }),
      context,
    );
    return Result.ok();
  }
}
