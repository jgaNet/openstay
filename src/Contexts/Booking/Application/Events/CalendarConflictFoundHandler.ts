import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { CalendarConflictFoundIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { CalendarConflictFoundEvent } from '@Contexts/Booking/Domain/Calendar/CalendarEvents';

/**
 * Tells the other contexts, in Booking's own words, that an imported event shares nights with a confirmed booking: the booking stands,
 * and Notifications tells the host of it, once for the calendar, the event and the booking (feature 97).
 */
export class CalendarConflictFoundHandler extends EventHandler<CalendarConflictFoundEvent> {
  async execute(event: CalendarConflictFoundEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(CalendarConflictFoundIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
