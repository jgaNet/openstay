import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingConfirmedEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact a booking records when it is confirmed at once into Booking's published language, which other
 * contexts read. It runs in a transaction of its own, and the integration event is durable with it (ADR 12).
 */
export class BookingConfirmedHandler extends EventHandler<BookingConfirmedEvent> {
  async execute(event: BookingConfirmedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(BookingConfirmedIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
