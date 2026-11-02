import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * A booking that was cancelled is given back what it says is refundable, if it was paid: the payment owes that much, and the
 * sweep asks the provider (docs/adr/0033-refunds-through-the-provider.md). A booking that owes no payment here is ignored.
 */
export class BookingCancelledIntegrationEventHandler extends EventHandler<BookingCancelledIntegrationEvent> {
  constructor(private readonly payments: IPaymentRepository) {
    super();
  }

  async execute(event: BookingCancelledIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, refundable, refundableTax } = event.payload;
    const payment = await this.payments.findByBooking(bookingId);
    if (!payment) return Result.ok();

    const cancelled = payment.cancel({ refundable, refundableTax });
    if (cancelled.isFailure()) return cancelled;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
