import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingDeclaredPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { PaymentDeclaredEvent } from '@Contexts/Payments/Domain/Payment/PaymentEvents';

/**
 * Tells Booking, in Payments' own words, that the host declared the booking paid directly: Booking keeps "paid" as a fact of its own,
 * so the lapse stops, and its status does not change. Payments does not verify the payment (ADR 40).
 */
export class PaymentDeclaredHandler extends EventHandler<PaymentDeclaredEvent> {
  async execute(event: PaymentDeclaredEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(BookingDeclaredPaidIntegrationEvent.set({ bookingId: event.payload.bookingId }), context);
    return Result.ok();
  }
}
