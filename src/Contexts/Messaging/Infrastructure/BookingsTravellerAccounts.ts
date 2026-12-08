import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { ITravellerAccounts } from '@Contexts/Messaging/Application/Ports/ITravellerAccounts';

/** Answers Messaging's ITravellerAccounts from Booking's read model (ADR 133): every account that made a booking. */
export class BookingsTravellerAccounts implements ITravellerAccounts {
  constructor(private readonly bookings: IBookingQueries) {}

  travellerIds(): Promise<string[]> {
    return this.bookings.findTravellerIds();
  }
}
