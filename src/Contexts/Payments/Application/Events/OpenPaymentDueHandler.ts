import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';

import { IListingCities } from '@Contexts/Payments/Application/Ports/IListingCities';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { BookingConfirmedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

/**
 * A booking was confirmed, at once or by its host's acceptance: its total is due from its traveller (ADR 32), and the payment keeps the
 * listing it is for, which a host's refund is asked of (ADR 36), and the host and the first night its payout is made from (ADR 37). It
 * keeps the city the booking is in and the city's tourist tax the total includes, read once now, so that the tax is collected for the
 * city and the stay it was booked for (feature 38). One payment per booking, so a booking confirmed twice owes it once; the reaction runs
 * in its own transaction, and what it saves is durable with the fact.
 */
export class OpenPaymentDueHandler extends EventHandler<BookingConfirmedIntegrationEvent> {
  constructor(
    private payments: IPayments,
    private cities: IListingCities,
  ) {
    super();
  }

  async execute(event: BookingConfirmedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, hostId, checkIn, travellerId, total, touristTax } = event.payload;
    if (await this.payments.loadForBooking(bookingId)) return Result.ok();

    const city = await this.cities.cityOf(listingId);
    const due = Payment.due({
      bookingId,
      listingId,
      hostId,
      checkIn,
      payerId: travellerId,
      amount: total,
      city,
      touristTax,
    });
    if (due.isFailure()) return due;

    const saved = await this.payments.save(due.data);
    if (saved.isFailure()) return saved;
    publishDomainEvents(due.data, context);
    return Result.ok();
  }
}
