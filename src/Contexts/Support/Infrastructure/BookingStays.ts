import { IStayFacts } from '@Contexts/Booking/Domain/Booking/Ports/IStayFacts';
import { IStays, StayAsked } from '@Contexts/Support/Application/Ports/IStays';

/**
 * Answers Support's `IStays` from Booking's read model (ADR 74): Support owns the question, Booking states the stay and which side the
 * account is on. This adapter is where Booking's answer is read for Support, as Reviews' adapter reads it for Reviews (ADR 59).
 */
export class BookingStays implements IStays {
  constructor(private readonly bookings: IStayFacts) {}

  async findStay(bookingId: string, accountId: string, today: string, at: Date): Promise<StayAsked | null> {
    return this.bookings.findStay(bookingId, accountId, today, at);
  }
}
