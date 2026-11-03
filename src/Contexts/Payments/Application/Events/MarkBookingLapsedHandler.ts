import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { BookingLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';

/**
 * A booking lapsed, nobody having paid it by its deadline (ADR 34): the payment it owes takes no more money from its traveller, and a
 * payment that succeeds for it, now or later, is refunded in full. The reaction runs in its own transaction, and what it saves is
 * durable with the fact. A booking this context owes no payment for is nothing to mark.
 */
export class MarkBookingLapsedHandler extends EventHandler<BookingLapsedIntegrationEvent> {
  constructor(private payments: IPayments) {
    super();
  }

  async execute(event: BookingLapsedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const payment = await this.payments.loadForBooking(event.payload.bookingId);
    if (!payment) return Result.ok();

    const marked = payment.bookingLapsed();
    if (marked.isFailure()) return marked;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
