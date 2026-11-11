/**
 * What Listings says of a listing for one account, as Moderation reads it when a report is made: whose listing it is, whether the
 * account can see it, and whether it is a member of the organisation the listing is in. Moderation owns the question; the answer comes
 * from an adapter over Listings' and Accounts' read models, so each context keeps the rule of who hosts and manages what.
 */
export interface ListingFacts {
  /** The listing's host. */
  hostId: string;
  /** Whether the account can see the listing: a published one, by anyone; any other, by its host and the members of its organisation. */
  visibleToCaller: boolean;
  /** Whether the account owns the organisation the listing is in, or is one of its managers or viewers. */
  memberOfItsOrganisation: boolean;
}

export interface IListingHosts {
  /** The listing as Listings states it for the account, or `null` when there is no listing with that id. */
  findListing(listingId: string, accountId: string): Promise<ListingFacts | null>;
}
