import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IHoldQueries } from '@Contexts/Booking/Application/Ports/IHoldQueries';
import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import {
  ITravellerBookingQueries,
  TravellerBookingRecord,
  TravellerHoldRecord,
  TravellerQuoteRecord,
} from '@Contexts/Booking/Domain/Booking/Ports/ITravellerBookingQueries';

/**
 * Answers the traveller export's port from Booking's own read side, in the shape that port states: each booking with
 * its history and its conditions, the quotes and the holds of one traveller. It reads the same views a traveller reads
 * of their own bookings, so what the export shows is what GET /bookings shows, without a contact or a payment (those
 * stay on the single booking). The order is the read side's, and the caller never sorts.
 */
export class TravellerBookingExports implements ITravellerBookingQueries {
  constructor(
    private readonly bookings: IBookingQueries,
    private readonly quotes: IQuoteQueries,
    private readonly holds: IHoldQueries,
  ) {}

  async bookingsOf(travellerId: string): Promise<TravellerBookingRecord[]> {
    const records: TravellerBookingRecord[] = [];
    for (const view of await this.bookings.forTraveller(travellerId)) {
      const history = await this.bookings.findHistory(view.id);
      const conditions = await this.bookings.findConditions(view.id);
      records.push({
        id: view.id,
        listingId: view.listingId,
        checkIn: view.checkIn,
        checkOut: view.checkOut,
        guests: view.guests,
        total: view.total,
        status: view.status,
        cancellationPolicy: view.cancellationPolicy,
        history: (history?.steps ?? []).map(step => ({ status: step.status, by: step.by, at: step.at })),
        conditions: (conditions?.versions ?? []).map(version => ({
          version: version.version,
          since: version.since,
          by: version.by,
          checkIn: version.checkIn,
          checkOut: version.checkOut,
          guests: version.guests,
          total: version.total,
          cancellationPolicy: version.cancellationPolicy,
          lines: version.lines,
          houseRules: version.houseRules,
        })),
      });
    }
    return records;
  }

  async quotesOf(travellerId: string): Promise<TravellerQuoteRecord[]> {
    return (await this.quotes.forTraveller(travellerId)).map(quote => ({
      id: quote.id,
      listingId: quote.listingId,
      checkIn: quote.checkIn,
      checkOut: quote.checkOut,
      guests: quote.guests,
      total: quote.total,
      validUntil: quote.validUntil,
      valid: quote.valid,
    }));
  }

  async holdsOf(travellerId: string): Promise<TravellerHoldRecord[]> {
    return (await this.holds.mine(travellerId)).map(hold => ({
      id: hold.id,
      listingId: hold.listingId,
      checkIn: hold.checkIn,
      checkOut: hold.checkOut,
      guests: hold.guests,
      expiresAt: hold.expiresAt,
    }));
  }
}
