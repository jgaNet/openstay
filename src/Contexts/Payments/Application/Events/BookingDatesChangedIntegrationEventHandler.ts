import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingDatesChangedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The anti-corruption reaction to a moved booking: what it owes is now the new stay's total, so a payment still due asks for that
 * (ADR 32). A payment under way or paid keeps its amount; the dates were refused for it.
 */
export class BookingDatesChangedIntegrationEventHandler extends EventHandler<BookingDatesChangedIntegrationEvent> {
  constructor(private readonly payments: IPaymentRepository) {
    super();
  }

  async execute(event: BookingDatesChangedIntegrationEvent): Promise<IResult<unknown>> {
    const payment = await this.payments.findByBooking(event.payload.bookingId);
    if (!payment || payment.status !== 'due') return Result.ok();

    const { checkIn, touristTax, cardFee, total } = event.payload;
    const repriced = payment.reprice(total, { checkIn, touristTax, cardFee });
    if (repriced.isFailure()) return repriced;

    const saved = await this.payments.save(payment);
    return saved.isFailure() ? saved : Result.ok();
  }
}
