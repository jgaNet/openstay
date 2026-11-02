import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

/**
 * A booking that is confirmed owes its total: its payment is due, with the tourist tax it carries and the city the listing is in,
 * read now (docs/adr/0040-tourist-tax-collected.md). A booking whose payment is owed already is not owed another.
 */
export class BookingConfirmedIntegrationEventHandler extends EventHandler<BookingConfirmedIntegrationEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly listingActors: IListingActors,
  ) {
    super();
  }

  async execute(event: BookingConfirmedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, hostId, travellerId, checkIn, total, touristTax } = event.payload;
    if (await this.payments.findByBooking(bookingId)) return Result.ok();

    // The host sees the listing of its own booking: a listing it cannot be read for is a broken fact, a programming error.
    const city = await this.listingActors.cityOf(listingId, hostId);
    if (city === undefined) throw new Error(`The listing ${listingId} of the booking ${bookingId} was not read`);

    const payment = Payment.due({
      bookingId,
      listingId,
      hostId,
      checkIn,
      city,
      travellerId,
      amount: total,
      touristTax,
    });
    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    publishDomainEvents(payment, context);
    return Result.ok();
  }
}
