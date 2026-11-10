/**
 * What Listings says of a listing for one account, as Reviews reads it when the guest of a stay is reviewed: whose listing it is and
 * whether the account manages the organisation it is in (ADR 60). Reviews owns the question; the answer comes from an adapter over
 * Listings' and Accounts' read models, so both keep their own facts.
 */
export interface ListingFacts {
  /** The listing's host: the one account whose listing it is. */
  hostId: string;
  /** Whether the account is the owner or a manager of the organisation the listing is in; false for an account that is neither. */
  managesOrganisation: boolean;
}

export interface IListingHosts {
  /** The listing as Listings states it for the account, or `null` when there is no listing with that id. */
  findListing(listingId: string, accountId: string): Promise<ListingFacts | null>;
  /** The ids of every listing the host hosts, in every state (ADR 61); none when the host hosts none. */
  listingIdsOf(hostId: string): Promise<string[]>;
}
