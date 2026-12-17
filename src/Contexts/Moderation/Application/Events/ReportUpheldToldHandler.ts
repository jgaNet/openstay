import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ModerationDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ReportUpheldEvent } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseEvents';

/**
 * The policy that tells an upheld decision to the people it concerns (ADR 154): said once as ModerationDecided, with the owner, the
 * reporters, the note and the last day it can be appealed. Notifications decides what each of them reads.
 */
export class ReportUpheldToldHandler extends EventHandler<ReportUpheldEvent> {
  async execute(event: ReportUpheldEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      ModerationDecidedIntegrationEvent.set({
        reportId: p.reportId,
        kind: p.kind,
        subjectId: p.subjectId,
        outcome: 'upheld',
        ownerId: p.ownerId,
        reporterIds: p.reporterIds,
        note: p.note,
        at: p.at,
        appealUntil: p.appealUntil,
      }),
      context,
    );
    return Result.ok();
  }
}
