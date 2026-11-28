import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IOrganisationListings } from '@Contexts/Accounts/Application/Ports/IOrganisationListings';

/**
 * Answers which listings an organisation holds from Listings' read model (ADR 26). Accounts owns the question, and this is
 * the only place Listings' read model is read from here: the composition root gives it the read model it is built on.
 */
export class ListingsOfOrganisations implements IOrganisationListings {
  constructor(private readonly listings: IListingQueries) {}

  listingIdsOf(organisationId: string): Promise<string[]> {
    return this.listings.findIdsByOrganisation(organisationId);
  }
}
