import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';

/**
 * A confirmed booking was cancelled, and its cancellation says what is refundable (ADR 35): the payment it owes takes no more money
 * from its traveller, and a payment that is paid for it refunds what is refundable, now or once it is paid. The reaction runs in its own
 * transaction, and what it saves is durable with the fact. A booking this context owes no payment for is nothing to mark.
 */
export class MarkBookingCancelledHandler extends EventHandler<BookingCancelledIntegrationEvent> {
  constructor(private payments: IPayments) {
    super();
  }

  async execute(event: BookingCancelledIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const payment = await this.payments.loadForBooking(event.payload.bookingId);
    if (!payment) return Result.ok();

    const marked = payment.bookingCancelled({ refundable: event.payload.refundable });
    if (marked.isFailure()) return marked;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
