/** Where a listing is: its city, and its country as an ISO 3166-1 alpha-2 code. */
export interface ListingPlace {
  city: string;
  country: string;
}

/**
 * Where listings are, a fact of Listings asked by Accounts through a port it owns (ADR 144), for the stamps of a passport; answered
 * by an adapter over Listings' read model. A listing no longer read is absent from the answer.
 */
export interface IListingPlaces {
  placesOf(listingIds: string[]): Promise<Map<string, ListingPlace>>;
}
