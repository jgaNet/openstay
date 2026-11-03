import { ExtraGuestsView, IExtraGuests } from '@Contexts/Listings/Application/Ports/IExtraGuests';
import { IExtraGuestFees } from '@Contexts/Pricing/Domain/Ports/IExtraGuestFees';

/** IExtraGuests answered from Pricing's read port, in Listings' words. */
export class PricingAsExtraGuests implements IExtraGuests {
  constructor(private fees: IExtraGuestFees) {}

  async of(listingId: string): Promise<ExtraGuestsView | null> {
    const fee = await this.fees.findOfListing(listingId);
    return fee ? { fromGuests: fee.fromGuests, perGuestPerNight: fee.perGuestPerNight } : null;
  }
}
