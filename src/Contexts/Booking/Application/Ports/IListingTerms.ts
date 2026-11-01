import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';

/**
 * The listings a search may offer, as Booking reads them from Listings: a port Booking owns, answered by an adapter
 * over Listings' read port (ADR 4). The order is stated here, once, and kept by the adapter: the lowest nightly price
 * first, then the listing first published, then by id. A search never sorts what this port answers.
 */
export interface IListingTerms {
  /** The published listings in the city, its case ignored, that take at least `guests` guests, in that order. */
  findPublished(search: { city: string; guests: number }): Promise<FoundListing[]>;
}
