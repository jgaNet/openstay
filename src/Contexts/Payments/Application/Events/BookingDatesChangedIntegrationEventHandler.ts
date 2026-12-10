import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingDatesChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { Clock } from '@SharedKernel/Application/Clock';

import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The anti-corruption reaction to a moved booking: what it owes is now the new stay's total, so a payment still due asks for that
 * (ADR 32). A payment started before the move reached Payments keeps its amount, and owes back what a lower total no longer costs
 * (ADR 141).
 */
export class BookingDatesChangedIntegrationEventHandler extends EventHandler<BookingDatesChangedIntegrationEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingDatesChangedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const payment = await this.payments.findByBooking(event.payload.bookingId);
    if (!payment) return Result.ok();

    const { checkIn, touristTax, cardFee, total } = event.payload;
    const repriced = payment.reprice(total, { checkIn, touristTax, cardFee }, this.clock());
    if (repriced.isFailure()) return repriced;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
