import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { OutsideCalendarStoppedAnsweringIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingCalendarIntegrationEvents';

import { OutsideCalendarStoppedAnsweringEvent } from '@Contexts/Booking/Domain/Calendar/CalendarEvents';

/**
 * Tells the other contexts, in Booking's own words, that an outside calendar a listing follows has gone six hours without a successful
 * read: Notifications tells the host of it, once per outage (the calendar-sync-health storm).
 */
export class OutsideCalendarStoppedAnsweringHandler extends EventHandler<OutsideCalendarStoppedAnsweringEvent> {
  async execute(event: OutsideCalendarStoppedAnsweringEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(OutsideCalendarStoppedAnsweringIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
