import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { BookingPaymentFailedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { PaymentFailedEvent } from '@Contexts/Payments/Domain/Payment/PaymentEvents';

/**
 * Tells Booking, in Payments' own words, that a booking's payment under way failed: the lapse it held resumes under the booking's
 * original deadline (ADR 34).
 */
export class PaymentFailedHandler extends EventHandler<PaymentFailedEvent> {
  constructor(private readonly clock: Clock) {
    super();
  }

  async execute(event: PaymentFailedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(
      BookingPaymentFailedIntegrationEvent.set({
        paymentId: event.payload.paymentId,
        bookingId: event.payload.bookingId,
        failedAt: this.clock().toISOString(),
      }),
      context,
    );
    return Result.ok();
  }
}
