import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IBookingTotals } from '@Contexts/Payments/Application/Ports/IBookingTotals';

/** Answers Payments' `IBookingTotals` from Booking's read model (ADR 156): the booking's total as it stands. */
export class BookingTotals implements IBookingTotals {
  constructor(private readonly bookings: IBookingQueries) {}

  async totalOf(bookingId: string): Promise<number | null> {
    return (await this.bookings.findView(bookingId))?.total ?? null;
  }
}
