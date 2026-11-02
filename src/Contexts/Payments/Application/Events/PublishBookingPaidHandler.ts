import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { BookingPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { PaymentSucceededEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

/**
 * Tells Booking that the provider confirmed the payment of its total, in the published words of the shared kernel (ADR 32). The fact
 * is made durable with the reaction's own transaction and relayed after its commit.
 */
export class PublishBookingPaidHandler extends EventHandler<PaymentSucceededEvent> {
  async execute(event: PaymentSucceededEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(BookingPaidIntegrationEvent.set({ bookingId: event.payload.bookingId }), context);
    return Result.ok();
  }
}
