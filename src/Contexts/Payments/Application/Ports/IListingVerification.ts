/**
 * Whether a listing was verified by an administrator (ADR 73), as the facts the direct transfer needs (feature trusted-direct-transfer):
 * the instructions and the proof are offered on a verified listing only. Payments owns the questions; the answers come from an adapter
 * over Listings' read model (the listing's `verifiedAt`), so Listings keeps the rule of what verifies a listing and what undoes it.
 */
export interface IListingVerification {
  /** Whether the listing is verified now: an administrator verified it and its address has not changed since. False for no listing. */
  isVerified(listingId: string): Promise<boolean>;
  /** Whether the host has at least one listing verified now: what their bank details say of the direct transfer. */
  hasVerifiedListing(hostId: string): Promise<boolean>;
}
