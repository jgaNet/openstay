import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ArrivalConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { ArrivalPresumedEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates an arrival presumed 24 hours after its time into Booking's published language: to Payments it settles the arrival as a
 * confirmation does, marked presumed (ADR 118). It runs in a transaction of its own, and the integration event is durable with it.
 */
export class ArrivalPresumedHandler extends EventHandler<ArrivalPresumedEvent> {
  async execute(event: ArrivalPresumedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, at } = event.payload;
    publishIntegrationEvent(ArrivalConfirmedIntegrationEvent.set({ bookingId, presumed: true, at }), context);
    return Result.ok();
  }
}
