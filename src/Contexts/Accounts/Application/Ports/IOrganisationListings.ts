/**
 * Which listings an organisation holds: a fact of Listings, asked by Accounts through a port Accounts owns, and answered
 * by an adapter over Listings' read model (ADR 26). The ids come in the order the listings were created.
 */
export interface IOrganisationListings {
  listingIdsOf(organisationId: string): Promise<string[]>;
}
