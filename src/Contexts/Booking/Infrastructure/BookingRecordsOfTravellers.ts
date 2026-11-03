import {
  ITravellerBookingRecords,
  TravellerBookingRecord,
  TravellerHoldRecord,
  TravellerQuoteRecord,
} from '@Contexts/Booking/Domain/Ports/ITravellerBookingRecords';
import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IHoldQueries } from '@Contexts/Booking/Application/Ports/IHoldQueries';
import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { bookingShownAt } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';
import { historyShownAt } from '@Contexts/Booking/Application/ReadModel/BookingHistoryEntry';

/**
 * A traveller's bookings, quotes and holds, read from the read ports of Booking and handed to Accounts' export in Booking's own shape
 * (ADR 53). A booking is shown as the traveller's list shows it at the moment asked, a request whose time is up included, with its
 * history and its conditions; the fields a booking's list does not show, its host's contact among them, are not copied.
 */
export class BookingRecordsOfTravellers implements ITravellerBookingRecords {
  constructor(
    private bookings: IBookingQueries,
    private quotes: IQuoteQueries,
    private holds: IHoldQueries,
  ) {}

  async bookingsOf(travellerId: string, at: string): Promise<TravellerBookingRecord[]> {
    const found = await this.bookings.findByTraveller(travellerId);
    return Promise.all(
      found.map(async stored => {
        const booking = bookingShownAt(stored, at);
        const history = historyShownAt(await this.bookings.historyOf(stored.id), booking, at);
        const conditions = await this.bookings.conditionsOf(stored.id);
        return {
          id: booking.id,
          listingId: booking.listingId,
          hostId: booking.hostId,
          checkIn: booking.checkIn,
          checkOut: booking.checkOut,
          guests: booking.guests,
          lines: booking.lines,
          total: booking.total,
          nightlyPrices: booking.nightlyPrices,
          cancellationPolicy: booking.cancellationPolicy,
          houseRules: booking.houseRules,
          status: booking.status,
          expiresAt: booking.expiresAt,
          ...(booking.paymentDueBy === undefined ? {} : { paymentDueBy: booking.paymentDueBy }),
          ...(booking.cancellation === undefined ? {} : { cancellation: booking.cancellation }),
          ...(booking.refund === undefined ? {} : { refund: booking.refund }),
          history,
          conditions,
        };
      }),
    );
  }

  async quotesOf(travellerId: string): Promise<TravellerQuoteRecord[]> {
    const quotes = await this.quotes.findByTraveller(travellerId);
    return quotes.map(
      ({
        id,
        listingId,
        checkIn,
        checkOut,
        guests,
        nights,
        lines,
        total,
        nightlyPrices,
        cancellationPolicy,
        houseRules,
        validUntil,
        code,
      }) => ({
        id,
        listingId,
        checkIn,
        checkOut,
        guests,
        nights,
        lines,
        total,
        nightlyPrices,
        cancellationPolicy,
        houseRules,
        validUntil,
        code,
      }),
    );
  }

  async holdsOf(travellerId: string, at: string): Promise<TravellerHoldRecord[]> {
    const holds = await this.holds.findRunningByTraveller(travellerId, at);
    return holds.map(({ id, listingId, checkIn, checkOut, guests, expiresAt }) => ({
      id,
      listingId,
      checkIn,
      checkOut,
      guests,
      expiresAt,
    }));
  }
}
