import { ExtraGuestTerms, IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { IExtraGuestFees } from '@Contexts/Pricing/Domain/Ports/IExtraGuestFees';

/** IStayPrices answered from Pricing's read port, in Booking's words. */
export class PricingAsStayPrices implements IStayPrices {
  constructor(private fees: IExtraGuestFees) {}

  async extraGuestsOf(listingId: string): Promise<ExtraGuestTerms | null> {
    const fee = await this.fees.findOfListing(listingId);
    return fee ? { fromGuests: fee.fromGuests, perGuestPerNight: fee.perGuestPerNight } : null;
  }
}
