import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * A booking that lapsed is not to be paid any more: its payment lapses with it, and what the provider takes of it afterwards
 * is refunded in full (docs/adr/0032-unpaid-bookings-lapse.md). A booking that owes no payment here is ignored.
 */
export class BookingLapsedIntegrationEventHandler extends EventHandler<BookingLapsedIntegrationEvent> {
  constructor(private readonly payments: IPaymentRepository) {
    super();
  }

  async execute(event: BookingLapsedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const payment = await this.payments.findByBooking(event.payload.bookingId);
    if (!payment) return Result.ok();

    const lapsed = payment.lapse();
    if (lapsed.isFailure()) return lapsed;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
