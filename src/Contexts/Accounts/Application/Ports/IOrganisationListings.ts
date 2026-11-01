/**
 * The listings an organisation holds, as Listings' facts reach Accounts: a listing moved into an organisation is recorded
 * once, whatever the number of times the fact is delivered (ADR 27).
 */
export interface IOrganisationListings {
  add({ organisationId, listingId }: { organisationId: string; listingId: string }): Promise<void>;
}
