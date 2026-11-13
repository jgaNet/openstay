import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { CalendarConflictFoundIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { CalendarConflictNoticeOwing } from '@Contexts/Notifications/Domain/CalendarConflictNotice/CalendarConflictNoticeOwing';

/**
 * The anti-corruption reaction to Booking's calendar conflict: the listing's host is owed the notice that tells them of it (feature 97).
 * Booking's payload is read here and nowhere else in this context.
 */
export class CalendarConflictFoundIntegrationEventHandler extends EventHandler<CalendarConflictFoundIntegrationEvent> {
  constructor(private readonly owing: CalendarConflictNoticeOwing) {
    super();
  }

  async execute(event: CalendarConflictFoundIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const owed = await this.owing.owe({
      id: event.payload.id,
      kind: 'calendar-conflict',
      hostId: event.payload.hostId,
      bookingId: event.payload.bookingId,
      listingId: event.payload.listingId,
      url: event.payload.url,
      uid: event.payload.uid,
      from: event.payload.from,
      to: event.payload.to,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
