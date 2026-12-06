import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { StayPaidIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { arrivalSettledBy } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingMarkedPaidEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact a booking records when it is paid into Booking's published language: Notifications tells the host of a card
 * payment that it is received and when its payout is released at the latest, and the traveller that their payment is confirmed
 * (feature arrival-held-payout, ADR 121). The arrival is read from the listing, as the arrival sweeps read it; a listing that cannot
 * be read leaves the release unknown, and the notices say so without a date. It runs in a transaction of its own, and the
 * integration event is durable with it.
 */
export class StayPaidHandler extends EventHandler<BookingMarkedPaidEvent> {
  constructor(private readonly listings: IListingTerms) {
    super();
  }

  async execute(event: BookingMarkedPaidEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const {
      bookingId,
      listingId,
      travellerId,
      hostId,
      checkIn,
      checkOut,
      total,
      currency,
      method,
      paidAt,
      checkInFrom,
    } = event.payload;
    const arrival = checkInFrom ? await this.listings.arrivalOf(listingId, checkIn, checkInFrom) : null;
    publishIntegrationEvent(
      StayPaidIntegrationEvent.set({
        bookingId,
        listingId,
        travellerId,
        hostId,
        checkIn,
        checkOut,
        total,
        currency,
        method,
        paidAt,
        payoutReleasedBy: arrival ? arrivalSettledBy(arrival.arrivesAt).toISOString() : null,
        timeZone: arrival ? arrival.timeZone : null,
      }),
      context,
    );
    return Result.ok();
  }
}
