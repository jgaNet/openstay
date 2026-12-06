import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ArrivalConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { ArrivalConfirmedEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the traveller's confirmation of their arrival into Booking's published language: Payments releases the payout of a card
 * payment (ADR 118). It runs in a transaction of its own, and the integration event is durable with it.
 */
export class ArrivalConfirmedHandler extends EventHandler<ArrivalConfirmedEvent> {
  async execute(event: ArrivalConfirmedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, at } = event.payload;
    publishIntegrationEvent(ArrivalConfirmedIntegrationEvent.set({ bookingId, presumed: false, at }), context);
    return Result.ok();
  }
}
