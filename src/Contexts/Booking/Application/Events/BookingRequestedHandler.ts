import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingRequestedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingRequestedEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact a booking records when a request is made at a listing in request mode into Booking's published
 * language. Accepting or declining the request afterwards publishes nothing: the host already knows of it (ADR 12).
 */
export class BookingRequestedHandler extends EventHandler<BookingRequestedEvent> {
  async execute(event: BookingRequestedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(BookingRequestedIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
