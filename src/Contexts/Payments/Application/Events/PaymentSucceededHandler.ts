import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { PaymentSucceededEvent } from '@Contexts/Payments/Domain/Payment/PaymentEvents';

/** Tells Booking, in Payments' own words, that the booking is paid: its status does not change (ADR 32). */
export class PaymentSucceededHandler extends EventHandler<PaymentSucceededEvent> {
  async execute(event: PaymentSucceededEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(BookingPaidIntegrationEvent.set({ bookingId: event.payload.bookingId }), context);
    return Result.ok();
  }
}
