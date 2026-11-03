import { IStayPrices, PricedStay } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';
import { IListingPriceQueries } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPriceQueries';

/**
 * Answers Booking's IStayPrices from Pricing's read model: the lines a stay costs, as Pricing states them, the nights, the discount
 * that applies and the extra guests (ADR 45). Booking keeps what it is given in its quote, so a stay given is never priced again.
 */
export class PricingStayPrices implements IStayPrices {
  constructor(private readonly prices: IListingPriceQueries) {}

  async linesOf(listingId: string, nightlyPrice: number, stay: PricedStay, at: Date): Promise<QuoteLine[]> {
    const lines = await this.prices.findStayLines(
      listingId,
      nightlyPrice,
      {
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        guests: stay.guests,
      },
      at,
    );
    return lines.map(line => ({ label: line.label, for: line.for, amount: line.amount }));
  }
}
