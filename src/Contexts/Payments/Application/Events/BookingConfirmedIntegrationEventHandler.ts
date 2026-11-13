import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The anti-corruption reaction to Booking's confirmed stay: the booking owes its total, so its payment is due. Booking's payload is read
 * here and nowhere else in this context. A stay that costs nothing, or a booking that has its payment already, opens nothing: a fact
 * delivered twice opens one payment (ADR 32). It runs in a transaction of its own.
 */
export class BookingConfirmedIntegrationEventHandler extends EventHandler<BookingConfirmedIntegrationEvent> {
  constructor(private readonly payments: IPaymentRepository) {
    super();
  }

  async execute(event: BookingConfirmedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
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
