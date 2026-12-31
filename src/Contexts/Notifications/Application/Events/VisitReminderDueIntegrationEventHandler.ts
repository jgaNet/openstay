import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { VisitReminderDueIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/TripIntegrationEvents';

import { VisitReminderNoticeOwing } from '@Contexts/Notifications/Domain/VisitReminderNotice/VisitReminderNoticeOwing';

/**
 * The anti-corruption reaction to a reminder fallen due (the storm visit-reminder-push): its member is owed one notice on their
 * devices, under the telling's id. Trips' payload is read here and nowhere else in this context.
 */
export class VisitReminderDueIntegrationEventHandler extends EventHandler<VisitReminderDueIntegrationEvent> {
  constructor(private readonly owing: VisitReminderNoticeOwing) {
    super();
  }

  async execute(event: VisitReminderDueIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, accountId, tripId, visitId, title, place, day, time, minutes, tripUrl } = event.payload;
    const owed = await this.owing.owe({
      id,
      kind: 'visit-reminder',
      accountId,
      tripId,
      visitId,
      title,
      place,
      day,
      time,
      minutes,
      tripUrl,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
