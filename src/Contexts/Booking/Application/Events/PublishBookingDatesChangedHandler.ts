import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingDatesChangedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { BookingDatesChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

/**
 * Tells Payments that a booking moved to other dates, so that the day its host is paid from is the one the stay has now (ADR 37).
 * Only the first night is told: the total is the one the traveller already owes, as Payments keeps it (ADR 32). The fact is durable
 * with the reaction's own transaction and relayed after its commit, as the other booking facts are.
 */
export class PublishBookingDatesChangedHandler extends EventHandler<BookingDatesChangedEvent> {
  async execute(event: BookingDatesChangedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      BookingDatesChangedIntegrationEvent.set({ bookingId: event.payload.bookingId, checkIn: event.payload.checkIn }),
      context,
    );
    return Result.ok();
  }
}
