import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ModerationDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ModerationNoticeOwing } from '@Contexts/Notifications/Domain/ModerationNotice/ModerationNoticeOwing';

/**
 * The anti-corruption reaction to Moderation's word that a report was decided, or an appeal answered (ADR 154): each person the
 * decision concerns is owed a notice of it. Moderation's payload is read here and nowhere else in this context.
 */
export class ModerationDecidedIntegrationEventHandler extends EventHandler<ModerationDecidedIntegrationEvent> {
  constructor(private readonly owing: ModerationNoticeOwing) {
    super();
  }

  async execute(event: ModerationDecidedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { reportId, kind, subjectId, outcome, ownerId, reporterIds, note, appealUntil } = event.payload;
    const owed = await this.owing.oweDecision({
      reportId,
      subject: kind,
      subjectId,
      outcome,
      ownerId,
      reporterIds,
      note,
      appealUntil,
    });
    if (owed.isFailure()) return owed;
    for (const notice of owed.data) publishDomainEvents(notice, context);
    return Result.ok();
  }
}
