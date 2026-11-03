import { ITravellerBookings } from '@Contexts/Accounts/Application/Ports/ITravellerBookings';
import { ITravellerBookingRecords } from '@Contexts/Booking/Domain/Ports/ITravellerBookingRecords';

/**
 * A traveller's bookings, quotes and holds, answered by Booking's read port: Accounts keeps none of them, and asks in its own words
 * through the port it owns (ADR 53).
 */
export class BookingAsTravellerBookings implements ITravellerBookings {
  constructor(private records: ITravellerBookingRecords) {}

  bookingsOf(accountId: string, at: string) {
    return this.records.bookingsOf(accountId, at);
  }

  quotesOf(accountId: string) {
    return this.records.quotesOf(accountId);
  }

  holdsOf(accountId: string, at: string) {
    return this.records.holdsOf(accountId, at);
  }
}
