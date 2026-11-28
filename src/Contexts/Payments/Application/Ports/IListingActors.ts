/**
 * Who acts on a listing, as the facts a payment needs about it: whose listing it is and who acts for it. Payments owns the
 * questions (ADR 36); the answers come from an adapter over Listings' read model and Accounts' organisations, so Listings
 * keeps the rule of who owns and manages what.
 */
export interface IListingActors {
  /** Whether the account is the listing's host, or a manager or owner of the organisation the listing is in: who refunds a booking. */
  managesListing(listingId: string, accountId: string): Promise<boolean>;
  /** Whether the account is the listing's host, or a member of the organisation the listing is in: who reads its bookings' refunds. */
  seesListing(listingId: string, accountId: string): Promise<boolean>;
}
