import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ReportUpheldEvent } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCaseEvents';

/**
 * The policy on an upheld report, for the audit log (feature 67): the decision is said as AdministratorDecided, once per decision, beside
 * ReportUpheld that the consumers act on. It is a second subscriber to the same fact, not a second handler of a command.
 */
export class ReportUpheldDecisionHandler extends EventHandler<ReportUpheldEvent> {
  async execute(event: ReportUpheldEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'report-upheld',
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
