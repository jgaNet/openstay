/**
 * A listing's terms as Booking reads them, in Booking's words: what a stay at it would cost and under which
 * conditions. Booking owns this shape; the adapter that answers it translates from Listings.
 */
export interface ListingTerms {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  status: string;
}

/**
 * The published listings Booking searches, owned by Booking and answered by an adapter over Listings' read
 * side (docs/adr/0003-search-reads-listings-through-a-port.md).
 */
export interface IListingTerms {
  /**
   * The published listings of this city, matched whatever its case, that take at least this many guests.
   *
   * ORDER — part of the answer, the same for everyone and never bought: the lowest nightly price first; then
   * the listing published first; then by id. Whoever answers keeps this order, and the caller never sorts.
   * The contract test of the adapter proves it.
   */
  publishedIn(city: string, guests: number): Promise<ListingTerms[]>;
}
