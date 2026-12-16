import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import {
  AdministratorDecidedIntegrationEvent,
  ModerationDecidedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { AppealConfirmedEvent } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseEvents';

/**
 * The policy on an appeal answered by confirming the decision (ADR 154): the owner and the reporters are told as ModerationDecided
 * (`appeal-confirmed`), and the audit log as AdministratorDecided. Nothing is given back.
 */
export class AppealConfirmedHandler extends EventHandler<AppealConfirmedEvent> {
  async execute(event: AppealConfirmedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      ModerationDecidedIntegrationEvent.set({
        reportId: p.reportId,
        kind: p.kind,
        subjectId: p.subjectId,
        outcome: 'appeal-confirmed',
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
        action: 'appeal-confirmed',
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
