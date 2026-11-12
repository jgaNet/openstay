import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IMonthlyBookings } from '@Contexts/Sustainability/Application/Ports/IMonthlyBookings';

/** Answers Sustainability's `IMonthlyBookings` from Booking's read model (feature 82): Booking states which bookings were confirmed when. */
export class BookingMonthlyBookings implements IMonthlyBookings {
  constructor(private readonly bookings: IBookingQueries) {}

  confirmedBetween(from: string, to: string): Promise<number> {
    return this.bookings.countConfirmedBetween(from, to);
  }
}
