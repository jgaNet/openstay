import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { VisitGuideVoicedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/TripIntegrationEvents';

import { agendaTodayPage, tripTodayPage } from '@Contexts/Trips/Application/TripPages';
import { VisitGuideVoicedEvent } from '@Contexts/Trips/Domain/VisitGuide/VisitGuideEvents';

/**
 * Translates a guide told in full into Trips' published language (the guide-voice-ready storm, ADR 241): Notifications tells the member
 * who wrote or revised it, in the inbox and on their devices. Durable with the sounds that make it true, in the same transaction.
 */
export class VisitGuideVoicedHandler extends EventHandler<VisitGuideVoicedEvent> {
  constructor(private readonly site: string) {
    super();
  }

  async execute(event: VisitGuideVoicedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, tripId, visitId, guideId, title, steps } = event.payload;
    publishIntegrationEvent(
      VisitGuideVoicedIntegrationEvent.set({
        id,
        accountId,
        tripId,
        visitId,
        guideId,
        title,
        steps,
        guideUrl: tripId ? tripTodayPage(this.site, tripId) : agendaTodayPage(this.site),
      }),
      context,
    );
    return Result.ok();
  }
}
