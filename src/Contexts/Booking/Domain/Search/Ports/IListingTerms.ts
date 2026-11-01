/** A listing as Booking reads it from Listings: what it is and its terms today. */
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
}
