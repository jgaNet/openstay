/**
 * The city a listing is in, asked of Listings through a port Payments owns (feature 38). A booking's city is read once, when the booking
 * is confirmed, and kept on its payment, so that the tourist tax is collected for the city the stay was booked in. Null when no listing
 * has the id.
 */
export interface IListingCities {
  cityOf(listingId: string): Promise<string | null>;
}
