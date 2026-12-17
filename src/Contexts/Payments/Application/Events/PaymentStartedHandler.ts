import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingPaymentStartedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { PaymentStartedEvent } from '@Contexts/Payments/Domain/Payment/PaymentEvents';

/**
 * Tells Booking, in Payments' own words, that the traveller started paying a booking at the provider: Booking holds the lapse while
 * the payment is under way, the lapse staying Booking's own rule (ADR 34).
 */
export class PaymentStartedHandler extends EventHandler<PaymentStartedEvent> {
  constructor(private readonly clock: Clock) {
    super();
  }

  async execute(event: PaymentStartedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      BookingPaymentStartedIntegrationEvent.set({
        paymentId: event.payload.paymentId,
        bookingId: event.payload.bookingId,
        startedAt: this.clock().toISOString(),
      }),
      context,
    );
    return Result.ok();
  }
}
