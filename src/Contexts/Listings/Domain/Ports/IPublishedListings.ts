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
 * What a search narrows the published listings by (ADR 16). Filters only remove listings: a listing is kept when it
 * passes every one of them. `amenities` are names from `AMENITIES`, already checked by the asking side with
 * `Amenities.create`; a listing must offer every one of them. `pets` keeps only the listings whose house rules allow
 * pets, and is false when a search does not ask for it.
 */
export interface PublishedFilter {
  maxNightlyPrice?: number;
  amenities: string[];
  pets: boolean;
}

/**
 * The published listings, as Booking's search reads them. It is a read port of Listings' own, in its Domain, and
 * the asking context translates the answer through a port it owns (ListingTerms, ADR 4).
 */
export interface IPublishedListings {
  /**
   * The published listings in a city that take at least `guests` guests and pass the filter, in the order a search
   * shows them: the lowest nightly price first, then the listing first published, then by id. The city is compared
   * without its case. The filter removes listings and never changes that order.
   */
  findPublishedInCity(city: string, guests: number, filter: PublishedFilter): Promise<PublishedListing[]>;
}
