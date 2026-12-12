import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { OutsideCalendarAnsweringAgainIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingCalendarIntegrationEvents';

import { OutsideCalendarAnsweringAgainEvent } from '@Contexts/Booking/Domain/Calendar/CalendarEvents';

/**
 * Tells the other contexts, in Booking's own words, that an outside calendar which had stopped answering was read again: Notifications
 * tells the host the outage is over, once (the calendar-sync-health storm).
 */
export class OutsideCalendarAnsweringAgainHandler extends EventHandler<OutsideCalendarAnsweringAgainEvent> {
  async execute(event: OutsideCalendarAnsweringAgainEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(OutsideCalendarAnsweringAgainIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
