/** What an account is to a listing: its host, a manager of the listing's organisation, or a viewer of it. */
export type ListingStanding = 'host' | 'manager' | 'viewer';

/**
 * Who acts for a listing: a fact Listings owns, asked through a port Payments owns. The adapter over Listings' read side sits
 * in Payments' Infrastructure. The standing is read when the command or the query runs, never cached
 * (docs/adr/0034-host-refunds.md; docs/adr/0025-collaborators-and-permissions.md).
 */
export interface IListingActors {
  /**
   * The standing the account holds on the listing, read now: its host, a manager or a viewer of the organisation it belongs
   * to. Undefined for anyone else, and for a listing the account does not see.
   */
  standingOn(listingId: string, accountId: string): Promise<ListingStanding | undefined>;
}
