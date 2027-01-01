import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { VisitReminderDueIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/TripIntegrationEvents';

import { tripTodayPage } from '@Contexts/Trips/Application/TripPages';
import { VisitReminderDueEvent } from '@Contexts/Trips/Domain/Trip/TripEvents';

/**
 * Translates a reminder fallen due into Trips' published language (the storm visit-reminder-push): Notifications tells it on the
 * member's devices. Durable with the trip that recorded it told, in the same transaction.
 */
export class VisitReminderDueHandler extends EventHandler<VisitReminderDueEvent> {
  constructor(private readonly site: string) {
    super();
  }

  async execute(event: VisitReminderDueEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, tripId, visitId, title, place, day, time, minutes } = event.payload;
    publishIntegrationEvent(
      VisitReminderDueIntegrationEvent.set({
        id,
        accountId,
        tripId,
        visitId,
        title,
        place,
        day,
        time,
        minutes,
        tripUrl: tripTodayPage(this.site, tripId),
      }),
      context,
    );
    return Result.ok();
  }
}
