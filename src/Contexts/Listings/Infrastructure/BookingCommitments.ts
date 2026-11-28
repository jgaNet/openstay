import { IListingCommitments } from '@Contexts/Listings/Application/Ports/IListingCommitments';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IQuoteQueries } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';

/**
 * Answers Listings' IListingCommitments from Booking's read models: a booking of the listing in any status, or a quote of it
 * still valid. Booking owns the bookings and the quotes; this is the only place Listings reads them (ADR 86).
 */
export class BookingCommitments implements IListingCommitments {
  constructor(
    private readonly bookings: IBookingQueries,
    private readonly quotes: IQuoteQueries,
  ) {}

  async isCommitted(listingId: string, at: Date): Promise<boolean> {
    if ((await this.bookings.findByListing(listingId)).length > 0) return true;
    return this.quotes.hasValidForListing(listingId, at);
  }
}
