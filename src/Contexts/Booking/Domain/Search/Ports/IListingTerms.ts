/** A listing as Booking reads it from Listings: what it is, who hosts it, and its terms today. */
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
  minNights: number;
  maxNights: number;
  /** The city's tourist tax, per guest and per night, in cents; 0 until its host declares one. */
  touristTax: number;
  /** How it is booked now: `instant`, confirmed at once, or `request`, which its host decides. */
  bookingMode: 'instant' | 'request';
}

/**
 * Booking's question to Listings, in Booking's words (owned port, ADR 4). The listings stay Listings'
 * business; an adapter over its read model answers.
 */
export interface IListingTerms {
  /**
   * The published listings of a city, whatever its case, that take at least that many guests — never a
   * draft, a suspended or an archived one — in the order stated once and the same for everyone, which
   * no caller re-sorts and nobody can buy:
   *   1. the lowest nightly price first;
   *   2. then the listing published first (its first publication, kept through a suspension);
   *   3. then by id.
   * None found is an empty list.
   */
  publishedIn(city: string, guests: number): Promise<ListingTerms[]>;
  /** The listing, whatever its state, or null; who may read or change its calendar is Booking's rule. */
  of(listingId: string): Promise<ListingTerms | null>;
}
