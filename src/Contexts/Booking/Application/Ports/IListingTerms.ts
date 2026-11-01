/** A listing as a search shows it: what a traveller reads of it. Booking's own words, not Listings' aggregate. */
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
 * The listings Booking searches, asked of Listings through this port, which Booking owns (ADR 4).
 *
 * Contract: the published listings of the city, whatever its case, that take that many guests, in the stated
 * order, the same for everyone — the lowest nightly price first, then the listing first published, then by id.
 * The order is kept by the answer, not by the caller: the search never sorts what the port returns, and the
 * contract test of the adapter holds it to this order.
 */
export interface IListingTerms {
  findPublishedInCity(city: string, guests: number): Promise<ListingTerms[]>;
}
