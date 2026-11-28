/**
 * Whether a listing's amounts are already promised in its currency, asked of Booking through a port Listings owns (ADR 86):
 * a booking of it, whatever its status, or a quote of it still valid. Booking keeps them; Listings keeps no copy.
 */
export interface IListingCommitments {
  /** Whether the listing has a booking in any status, or a quote whose validity has not ended at `at`. */
  isCommitted(listingId: string, at: Date): Promise<boolean>;
}
