/**
 * What Listings says of a listing for one account, as Messaging reads it when a command or a query runs: whose listing it is,
 * whether it is published, and what the account is to the organisation it is in. Messaging owns the question; the answer comes
 * from an adapter over Listings' and Accounts' read models, so Listings keeps the rule of who hosts and manages what.
 */
export interface ListingFacts {
  /** The listing's host. */
  hostId: string;
  /** Whether the listing is published: anyone signed in may write to the host of a published listing. */
  published: boolean;
  /** Whether the account owns the organisation the listing is in, or is one of its managers. */
  managesOrganisation: boolean;
  /** Whether the account is a viewer of the organisation the listing is in. */
  viewsOrganisation: boolean;
}

export interface IListingHosts {
  /** The listing as Listings states it for the account, or `null` when there is no listing with that id. */
  findListing(listingId: string, accountId: string): Promise<ListingFacts | null>;
  /** The host of each listing named (a listing that is not there has none in the answer). */
  findHosts(listingIds: string[]): Promise<Map<string, string>>;
  /** The ids of the listings the account hosts, or that are in an organisation it owns or is a member of. */
  findListingsOf(accountId: string): Promise<string[]>;
}
