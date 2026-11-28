import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IHoldQueries } from '@Contexts/Booking/Domain/Hold/Ports/IHoldQueries';
import { IQuoteQueries } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';
import {
  ExportedBooking,
  ExportedHold,
  ExportedQuote,
  ITravellerBookings,
} from '@Contexts/Accounts/Application/Ports/ITravellerBookings';

/**
 * Answers what Booking holds about a traveller from Booking's read models. Accounts owns the question; this is the only
 * place Booking's read models are read from here. The booking's payment is not part of it: Payments' receipts are.
 */
export class BookingsOfTravellers implements ITravellerBookings {
  constructor(
    private readonly bookings: IBookingQueries,
    private readonly quotes: IQuoteQueries,
    private readonly holds: IHoldQueries,
  ) {}

  async bookingsOf(travellerId: string): Promise<ExportedBooking[]> {
    const views = await this.bookings.findByTraveller(travellerId);
    return Promise.all(
      views.map(async view => {
        const history = await this.bookings.findHistory(view.id);
        const conditions = await this.bookings.findConditions(view.id);
        return {
          id: view.id,
          listingId: view.listingId,
          hostId: view.hostId,
          checkIn: view.checkIn,
          checkOut: view.checkOut,
          guests: view.guests,
          lines: view.lines,
          nightlyPrices: view.nightlyPrices,
          total: view.total,
          cancellationPolicy: view.cancellationPolicy,
          houseRules: view.houseRules,
          status: view.status,
          ...(view.expiresAt ? { expiresAt: view.expiresAt } : {}),
          ...(view.cancellation ? { cancellation: view.cancellation } : {}),
          ...(view.refund ? { refund: view.refund } : {}),
          ...(view.contact ? { contact: view.contact } : {}),
          history: history?.entries ?? [],
          conditions: conditions?.versions ?? [],
        };
      }),
    );
  }

  async quotesOf(travellerId: string): Promise<ExportedQuote[]> {
    const views = await this.quotes.findByTraveller(travellerId);
    return views.map(({ travellerId: _own, ...quote }) => quote);
  }

  async holdsOf(travellerId: string, at: Date): Promise<ExportedHold[]> {
    return this.holds.findRunningByTraveller(travellerId, at);
  }
}
