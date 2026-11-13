/**
 * The country a listing is in, as its host set it, for the yearly report on hosts (feature 94, ADR 93). Payments owns the question; the
 * answer comes from an adapter over Listings' read model. Null for a listing with no country.
 */
export interface IListingCountries {
  countryOf(listingId: string): Promise<string | null>;
}
