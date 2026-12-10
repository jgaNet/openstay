import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The anti-corruption reaction to Booking's cancellation: what the cancellation owes back is owed to the traveller, never more than
 * was paid (ADR 35). A payment already made is refunded at once; one still under way is refunded when its success comes; a booking with
 * no payment, or one never paid, owes nothing. A payment already refunded, or a cancellation already heard, is nothing new, so a fact
 * delivered twice owes one refund. It runs in a transaction of its own.
 */
export class BookingCancelledIntegrationEventHandler extends EventHandler<BookingCancelledIntegrationEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingCancelledIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const payment = await this.payments.findByBooking(event.payload.bookingId);
    if (!payment) return Result.ok();

    payment.cancel(event.payload.refundable, this.clock());
    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
