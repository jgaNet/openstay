import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingDeclaredPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentsIntegrationEvents';

import { PaymentDeclaredEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

/**
 * A payment the host declared paid makes its booking paid as far as OpenStay knows: Payments says so, in its public words, and
 * Booking keeps the fact so that the booking does not lapse. Nothing is verified by it (docs/adr/0038-direct-payment-declared-by-the-host.md).
 */
export class PaymentDeclaredHandler extends EventHandler<PaymentDeclaredEvent> {
  async execute(event: PaymentDeclaredEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(BookingDeclaredPaidIntegrationEvent.set({ bookingId: event.payload.bookingId }), context);
    return Result.ok();
  }
}
