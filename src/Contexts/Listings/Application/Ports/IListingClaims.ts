/**
 * A claim about a booking of the listing, as Listings reads it for its history (ADR 167): what it is about, who opened it and for
 * how much, the answer of the other side, and the administrator's decision.
 */
export interface ListingClaimStory {
  claimId: string;
  bookingId: string;
  kind: string;
  openedBy: 'traveller' | 'host';
  amount: number;
  at: string;
  answer: { by: string; at: string } | null;
  decision: { outcome: string; by: string; at: string; amount: number | null } | null;
}

/** The claims about the bookings of a listing, answered from Support's read model (ADR 167). */
export interface IListingClaims {
  ofBookings(bookingIds: string[]): Promise<ListingClaimStory[]>;
}
