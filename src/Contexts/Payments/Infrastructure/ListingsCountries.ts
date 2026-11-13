import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IListingCountries } from '@Contexts/Payments/Application/Ports/IListingCountries';

/**
 * Answers Payments' `IListingCountries` from Listings' read model (ADR 93): the country a listing is in, as its host set it, `FR` until then.
 * Listings keeps the rule of the country; this only reads it for the yearly report on hosts.
 */
export class ListingsCountries implements IListingCountries {
  constructor(private readonly listings: IListingQueries) {}

  async countryOf(listingId: string): Promise<string | null> {
    const listing = await this.listings.findView(listingId);
    return listing ? listing.country : null;
  }
}
