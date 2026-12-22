import { JourneyBooking, JourneyQuote } from '@Contexts/Journeys/Domain/Journey/ReadModels';

/**
 * The quotes and the bookings a journey refers to, as Journeys asks Booking for them (ADR 195): Journeys owns the question, Booking's
 * read models answer it. Each is the caller's or nothing: another traveller's quote or booking is not there.
 */
export interface IJourneyStays {
  /** The quote of this id if the traveller was given it; null when there is none, or it is another account's. */
  findQuote(quoteId: string, travellerId: string): Promise<JourneyQuote | null>;
  /** The booking the traveller made with this idempotency key, whatever its status since; null when they never used it. */
  findBooking(travellerId: string, idempotencyKey: string): Promise<JourneyBooking | null>;
  /** The booking the traveller made from this quote with no key of their own, whatever its status since; null when none. */
  findBookingOfQuote(travellerId: string, quoteId: string): Promise<JourneyBooking | null>;
}
