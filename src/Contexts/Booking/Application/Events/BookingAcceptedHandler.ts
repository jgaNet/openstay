import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingAcceptedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingRequestAcceptedEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact a host's acceptance records into Booking's published language: the request is now a confirmed stay that
 * owes its total, which Payments opens a payment for. Notices are not sent for it: the host made the decision (ADR 12, ADR 32).
 */
export class BookingAcceptedHandler extends EventHandler<BookingRequestAcceptedEvent> {
  async execute(event: BookingRequestAcceptedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(BookingAcceptedIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
