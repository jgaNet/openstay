import { IStayFacts } from '@Contexts/Booking/Domain/Booking/Ports/IStayFacts';
import { IStays, StayAsked } from '@Contexts/Reviews/Application/Ports/IStays';

/**
 * Answers Reviews' `IStays` from Booking's read model (ADR 59): Reviews owns the question, Booking states the stay. This adapter is
 * where Booking's answer is read for Reviews, as Messaging's adapters read Booking's and Listings' for Messaging.
 */
export class BookingStays implements IStays {
  constructor(private readonly bookings: IStayFacts) {}

  async findStay(bookingId: string, accountId: string, today: string, at: Date): Promise<StayAsked | null> {
    return this.bookings.findStay(bookingId, accountId, today, at);
  }
}
