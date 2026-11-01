import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/** A published listing as another context reads it: its terms and the moment it was first published. */
export interface PublishedListing {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
  minNights: number;
  maxNights: number;
  status: ListingStatus;
  firstPublishedAt: string;
}

/**
 * The published listings, as Booking's search reads them. It is a read port of Listings' own, in its Domain, and
 * the asking context translates the answer through a port it owns (ListingTerms, ADR 4).
 */
export interface IPublishedListings {
  /**
   * The published listings in a city that take at least `guests` guests, in the order a search shows them: the
   * lowest nightly price first, then the listing first published, then by id. The city is compared without its case.
   */
  findPublishedInCity(city: string, guests: number): Promise<PublishedListing[]>;
}
