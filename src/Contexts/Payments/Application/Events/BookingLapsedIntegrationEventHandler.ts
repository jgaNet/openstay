import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The anti-corruption reaction to Booking's lapse: the booking can no longer be paid, and a payment already made for it is owed back
 * in full, while one that succeeds later is refunded too (ADR 34). A booking with no payment owes none. A booking already marked
 * lapsed is nothing new, so a fact delivered twice owes one refund. It runs in a transaction of its own.
 */
export class BookingLapsedIntegrationEventHandler extends EventHandler<BookingLapsedIntegrationEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingLapsedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const payment = await this.payments.findByBooking(event.payload.bookingId);
    if (!payment || payment.lapsed) return Result.ok();

    payment.lapse(this.clock());
    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
