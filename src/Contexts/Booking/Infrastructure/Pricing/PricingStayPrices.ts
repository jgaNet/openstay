import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';
import { IStayPriceQueries } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IStayPriceQueries';

/** Answers Booking's StayPrices port from Pricing's read side, in Booking's own words: each line Pricing gives becomes a quote line as it is. */
export class PricingStayPrices implements IStayPrices {
  constructor(private readonly prices: IStayPriceQueries) {}

  async linesOf(listingId: string, stay: { guests: number; nights: number }): Promise<QuoteLine[]> {
    const lines = await this.prices.extraGuestLines(listingId, stay);
    return lines.map(line => ({ label: line.label, for: line.for, amount: line.amount }));
  }
}
