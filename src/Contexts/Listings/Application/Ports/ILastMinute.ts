/** The last-minute discount a listing shows: a percentage for the stays that start within some days of today. */
export interface LastMinuteView {
  withinDays: number;
  percent: number;
}

/**
 * What Listings asks about a listing's price to show it: the last-minute discount, which Pricing decides. Listings asks in its own
 * words, through this port, answered by an adapter over Pricing's read port; read when the query runs, and never cached.
 */
export interface ILastMinute {
  /** The discount of the listing, or null until its host sets one. */
  of(listingId: string): Promise<LastMinuteView | null>;
}
