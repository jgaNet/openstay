import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { BookingDeclaredPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';

import { PaymentDeclaredEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

/**
 * Tells Booking that the host declared the booking's total paid, so that Booking stops its lapse as it does for a paid one (feature 36).
 * It says nothing of a verified payment: the declaration is the host's word, and Booking hears it in the published words of the shared
 * kernel. The fact is made durable with the reaction's own transaction and relayed after its commit.
 */
export class PublishBookingDeclaredPaidHandler extends EventHandler<PaymentDeclaredEvent> {
  async execute(event: PaymentDeclaredEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(BookingDeclaredPaidIntegrationEvent.set({ bookingId: event.payload.bookingId }), context);
    return Result.ok();
  }
}
