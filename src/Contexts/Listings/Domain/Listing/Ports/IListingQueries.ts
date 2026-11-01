import { BookingModeName } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/DTOs';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/ListingDescription';

/** A listing as a screen reads it. */
export interface ListingView {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
  status: ListingStatus;
  minNights: number;
  maxNights: number;
  /** The city's tourist tax, per guest and per night, in cents; 0 until declared. */
  touristTax: number;
  /** How it is booked: `instant`, confirmed at once, or `request`, which its host decides; `instant` until set. */
  bookingMode: BookingModeName;
}

export interface IListingQueries {
  /** The listing, whatever its state, or null; who may see it is the query handler's rule. */
  findListing(id: string): Promise<ListingView | null>;
  /** The host's listings, whatever their state, the most recently created first. */
  findByHost(hostId: string): Promise<ListingView[]>;
  /**
   * The published listings of a city, whatever its case, that take at least that many guests, in the
   * order stated once for everyone: the lowest nightly price first, then the listing published first,
   * then by id. A draft, a suspended or an archived listing is never among them.
   */
  findPublishedIn(city: string, guests: number): Promise<ListingView[]>;
}
