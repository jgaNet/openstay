import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { VisitGuideVoicedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/TripIntegrationEvents';

import { GuideVoicedNoticeOwing } from '@Contexts/Notifications/Domain/GuideNotice/GuideVoicedNoticeOwing';

/**
 * The anti-corruption reaction to a guide told in full (the guide-voice-ready storm, ADR 241): the member who wrote or revised it is
 * owed one notice, under the telling's id. Trips' payload is read here and nowhere else in this context.
 */
export class VisitGuideVoicedIntegrationEventHandler extends EventHandler<VisitGuideVoicedIntegrationEvent> {
  constructor(private readonly owing: GuideVoicedNoticeOwing) {
    super();
  }

  async execute(event: VisitGuideVoicedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, tripId, visitId, guideId, title, steps, guideUrl } = event.payload;
    const owed = await this.owing.owe({
      id,
      kind: 'guide-voiced',
      accountId,
      tripId: tripId ?? null,
      visitId,
      guideId,
      title,
      steps,
      guideUrl,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
