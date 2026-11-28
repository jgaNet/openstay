/**
 * A listing's rating as a search shows it: each criterion's average over its published reviews, rounded half up to one decimal, the
 * overall of those, and how many reviews (ADR 61).
 */
export interface ListingRatingView {
  cleanliness: number;
  accuracy: number;
  communication: number;
  overall: number;
  count: number;
}

/**
 * The ratings of listings, asked of Reviews through a port Booking owns (ADR 61): the published reviews of each listing, averaged by
 * Reviews' read side. Booking keeps no copy; a search shows each listing it finds with the rating it has as of the day asked.
 */
export interface IListingRatings {
  /** The rating of each listing asked, by listing id, as of `today`; a listing with no published review has no entry (its rating is `null`). */
  findRatings(listingIds: string[], today: string): Promise<Map<string, ListingRatingView>>;
}
