/**
 * A review written about a stay at the listing, as Listings reads it for its history (ADR 167): the traveller's review of the
 * stay (`stay`) or the host's review of the guest (`guest`), its author, its rating out of 5, when, whether it was removed by
 * moderation, and when the host replied to it.
 */
export interface ListingReviewStory {
  bookingId: string;
  travellerId: string;
  kind: 'stay' | 'guest';
  authorId: string;
  rating: number;
  at: string;
  removed: boolean;
  repliedAt: string | null;
}

/** The reviews of the stays at a listing, answered from Reviews' read model (ADR 167). */
export interface IListingReviewHistory {
  ofListing(listingId: string): Promise<ListingReviewStory[]>;
}
