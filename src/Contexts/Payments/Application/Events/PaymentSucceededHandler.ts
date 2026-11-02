import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishIntegrationEvent } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/PaymentsIntegrationEvents';

import { PaymentSucceededEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

/** A payment that succeeded makes its booking paid: Payments says so, in its public words, and Booking keeps the fact. */
export class PaymentSucceededHandler extends EventHandler<PaymentSucceededEvent> {
  async execute(event: PaymentSucceededEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(BookingPaidIntegrationEvent.set({ bookingId: event.payload.bookingId }), context);
    return Result.ok();
  }
}
