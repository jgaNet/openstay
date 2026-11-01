import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';
import { ListingTerms } from '@Contexts/Booking/Application/ReadModel/ListingTerms';

/**
 * The listings Booking reads from Listings: a port Booking owns, answered by an adapter over Listings' read ports
 * (ADR 4 and ADR 5). It carries two answers: the published listings of a search, and the terms of one listing whatever
 * its state, for its host's rule and its stay limits.
 */
export interface IListingTerms {
  /**
   * The published listings in the city, its case ignored, that take at least `guests` guests, in that order. The order
   * is stated here, once, and kept by the adapter: the lowest nightly price first, then the listing first published,
   * then by id. A search never sorts what this port answers.
   */
  findPublished(search: { city: string; guests: number }): Promise<FoundListing[]>;

  /** The terms of the listing with this id, whatever its state, or null when none has it. */
  findListing(id: string): Promise<ListingTerms | null>;
}
