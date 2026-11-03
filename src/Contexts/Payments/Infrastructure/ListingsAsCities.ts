import { IListingCities } from '@Contexts/Payments/Application/Ports/IListingCities';
import { ITermsOfListings } from '@Contexts/Listings/Domain/Ports/ITermsOfListings';

/** IListingCities answered from Listings' terms, in Payments' words (feature 38). A listing without an id is nobody's. */
export class ListingsAsCities implements IListingCities {
  constructor(private listings: ITermsOfListings) {}

  async cityOf(listingId: string): Promise<string | null> {
    if (listingId.trim() === '') return null;
    const terms = await this.listings.findTerms(listingId);
    return terms ? terms.city : null;
  }
}
