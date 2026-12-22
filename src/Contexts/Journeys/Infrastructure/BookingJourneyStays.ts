import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IQuoteQueries } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';
import { IJourneyStays } from '@Contexts/Journeys/Application/Ports/IJourneyStays';
import { JourneyBooking, JourneyQuote } from '@Contexts/Journeys/Domain/Journey/ReadModels';

/**
 * Answers Journeys' `IJourneyStays` from Booking's read models: a quote of the caller by its id, and a booking of the caller by the
 * idempotency key it was made with (Booking's own lookup). Journeys owns the question; this adapter is the one place it reads Booking
 * (ADR 195). Another traveller's quote or booking is answered as none.
 */
export class BookingJourneyStays implements IJourneyStays {
  constructor(
    private readonly quotes: IQuoteQueries,
    private readonly bookings: IBookingQueries,
  ) {}

  async findQuote(quoteId: string, travellerId: string): Promise<JourneyQuote | null> {
    const quote = await this.quotes.findView(quoteId);
    if (!quote || quote.travellerId !== travellerId) return null;
    return {
      id: quote.id,
      listingId: quote.listingId,
      checkIn: quote.checkIn,
      checkOut: quote.checkOut,
      guests: quote.guests,
      children: quote.children,
      total: quote.total,
      currency: quote.currency,
      validUntil: quote.validUntil,
      digest: quote.digest,
    };
  }

  async findBooking(travellerId: string, idempotencyKey: string): Promise<JourneyBooking | null> {
    const booking = await this.bookings.findByTravellerAndKey(travellerId, idempotencyKey);
    return booking ? { id: booking.id, status: booking.status } : null;
  }

  /** A booking made with no key of the caller's is kept under its quote's, `quote:<id>`, so that a quote is booked once (BookStay). */
  async findBookingOfQuote(travellerId: string, quoteId: string): Promise<JourneyBooking | null> {
    return this.findBooking(travellerId, `quote:${quoteId}`);
  }
}
