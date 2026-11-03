import { IStaysToComeRecords } from '@Contexts/Booking/Domain/Ports/IStaysToComeRecords';
import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { bookingShownAt } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';

/**
 * Whether an account has a stay to come, read from the bookings of the account as a traveller and as a host. A booking counts as the list
 * shows it at the moment asked, so a request whose time is up does not count; its check-out must be after the day of that moment.
 */
export class BookingRecordsOfStays implements IStaysToComeRecords {
  constructor(private bookings: IBookingQueries) {}

  async hasStayToCome(accountId: string, at: string): Promise<boolean> {
    const today = at.slice(0, 10);
    const found = [...(await this.bookings.findByTraveller(accountId)), ...(await this.bookings.findByHost(accountId))];
    return found.some(stored => {
      const booking = bookingShownAt(stored, at);
      return (booking.status === 'requested' || booking.status === 'confirmed') && booking.checkOut > today;
    });
  }
}
