import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { BookingWindowFields } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDaysFields } from '@Contexts/Listings/Domain/Listing/ArrivalDays';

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
  /** How soon and how far ahead a stay may start, in days: a search for dates keeps the listing only when the check-in is inside it (ADR 21). */
  bookingWindow: BookingWindowFields;
  /** The days a stay may start on and end on: a search for dates keeps the listing only when both are allowed (ADR 22). */
  arrivalDays: ArrivalDaysFields;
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
 * A box of the map a search is limited to: the southern and northern latitudes and the western and eastern longitudes,
 * in degrees. Its edges are inside it. The asking side has checked that it makes sense (south not above north, west not
 * east of east), so the port does not.
 */
export interface PublishedArea {
  south: number;
  west: number;
  north: number;
  east: number;
}

/**
 * What a search asks for of the published listings: a city, when it names one; a box, when it names one; the guests and
 * the filter. A search names a city, a box or both; with a box, only the listings placed inside it are answered, and a
 * listing with no location is never inside one (ADR 18).
 */
export interface PublishedCriteria {
  /** The city, compared without its case; every city when absent. */
  city?: string;
  /** The box the listings must be placed inside, its edges included; every place when absent. */
  area?: PublishedArea;
  guests: number;
  filter: PublishedFilter;
}

/**
 * The published listings, as Booking's search reads them. It is a read port of Listings' own, in its Domain, and
 * the asking context translates the answer through a port it owns (ListingTerms, ADR 4).
 */
export interface IPublishedListings {
  /**
   * The published listings that match the criteria and take at least `guests` guests, in the order a search shows them:
   * the lowest nightly price first, then the listing first published, then by id. The filter and the area remove listings
   * and never change that order.
   */
  findPublished(criteria: PublishedCriteria): Promise<PublishedListing[]>;
}
