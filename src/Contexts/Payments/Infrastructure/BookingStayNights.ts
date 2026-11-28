import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IStayNights } from '@Contexts/Payments/Application/Ports/IStayNights';
import { StayNightsLine } from '@Contexts/Payments/Domain/HostsReport/HostsReport';

/**
 * Answers Payments' `IStayNights` from Booking's read model (ADR 93): Payments owns the question, Booking states the stays and their nights
 * by their current dates. This is the only place Booking's answer is read for Payments' yearly report on hosts.
 */
export class BookingStayNights implements IStayNights {
  constructor(private readonly bookings: IBookingQueries) {}

  async stayNightsCheckingIn(from: string, to: string): Promise<StayNightsLine[]> {
    const stays = await this.bookings.stayNightsCheckingInBetween(from, to);
    return stays.map(stay => ({
      bookingId: stay.bookingId,
      listingId: stay.listingId,
      hostId: stay.hostId,
      currency: stay.currency,
      checkIn: stay.checkIn,
      nights: stay.nights,
    }));
  }
}
