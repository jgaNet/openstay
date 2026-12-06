import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { StayPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { BookingMarkedPaidEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact a booking records when it is paid into Booking's published language: Notifications tells the host of a card
 * payment that it is received (feature arrival-held-payout). It runs in a transaction of its own, and the integration event is
 * durable with it.
 */
export class StayPaidHandler extends EventHandler<BookingMarkedPaidEvent> {
  async execute(event: BookingMarkedPaidEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, travellerId, hostId, checkIn, checkOut, total, currency, method } = event.payload;
    publishIntegrationEvent(
      StayPaidIntegrationEvent.set({
        bookingId,
        listingId,
        travellerId,
        hostId,
        checkIn,
        checkOut,
        total,
        currency,
        method,
      }),
      context,
    );
    return Result.ok();
  }
}
