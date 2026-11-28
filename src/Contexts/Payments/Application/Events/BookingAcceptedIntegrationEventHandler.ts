import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingAcceptedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The anti-corruption reaction to Booking's accepted request: the booking is confirmed and owes its total, so its payment is due, as a
 * stay confirmed at once is (ADR 32). It runs in a transaction of its own.
 */
export class BookingAcceptedIntegrationEventHandler extends EventHandler<BookingAcceptedIntegrationEvent> {
  constructor(private readonly payments: IPaymentRepository) {
    super();
  }

  async execute(event: BookingAcceptedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, travellerId, hostId, checkIn, city, touristTax, cardFee, total, currency, dueBy } =
      event.payload;
    if (total <= 0) return Result.ok();
    if (await this.payments.findByBooking(bookingId)) return Result.ok();

    const created = Payment.due({
      bookingId,
      travellerId,
      listingId,
      hostId,
      checkIn,
      city,
      touristTax,
      cardFee,
      amount: total,
      currency: currency ?? 'EUR',
      dueBy,
    });
    if (created.isFailure()) return created;

    const saved = await this.payments.save(created.data);
    if (saved.isFailure()) return saved;

    publishDomainEvents(created.data, context);
    return Result.ok();
  }
}
