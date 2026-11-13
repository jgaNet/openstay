import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IBookingCounts } from '@Contexts/Backoffice/Application/Ports/IBookingCounts';

/** Answers the bookings made in a span from Booking's read model. */
export class BookingBookingCounts implements IBookingCounts {
  constructor(private readonly bookings: IBookingQueries) {}

  madeBetween(from: string, to: string): Promise<number> {
    return this.bookings.countMadeBetween(from, to);
  }
}
