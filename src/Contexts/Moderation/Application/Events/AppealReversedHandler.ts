import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import {
  AdministratorDecidedIntegrationEvent,
  ModerationDecidedIntegrationEvent,
  ReportReversedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { AppealReversedEvent } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseEvents';

/**
 * The policy on an appeal answered by reversing the decision (ADR 154): the contexts that took the subject away are told as
 * ReportReversed, and give it back in their own words; the owner and the reporters are told as ModerationDecided (`appeal-reversed`),
 * and the audit log as AdministratorDecided.
 */
export class AppealReversedHandler extends EventHandler<AppealReversedEvent> {
  async execute(event: AppealReversedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      ReportReversedIntegrationEvent.set({ reportId: p.reportId, kind: p.kind, subjectId: p.subjectId }),
      context,
    );
    publishIntegrationEvent(
      ModerationDecidedIntegrationEvent.set({
        reportId: p.reportId,
        kind: p.kind,
        subjectId: p.subjectId,
        outcome: 'appeal-reversed',
        ownerId: p.ownerId,
        reporterIds: p.reporterIds,
        note: p.note,
        at: p.at,
        appealUntil: null,
      }),
      context,
    );
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'appeal-reversed',
        subjectId: p.subjectId,
        adminId: p.answeredBy,
        note: p.note,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
