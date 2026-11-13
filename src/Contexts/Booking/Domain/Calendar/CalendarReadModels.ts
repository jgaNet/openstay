/**
 * One listing of a host as the host's occupancy shows it, over a range of nights: how many of them the listing could be
 * booked (not blocked), how many confirmed bookings take, and the occupancy, a whole percentage of the first, rounded
 * down, 0 when the first is 0 (ADR 24).
 */
export interface ListingOccupancy {
  listingId: string;
  availableNights: number;
  bookedNights: number;
  occupancy: number;
}

/** One night of a calendar as a screen reads it: whether a traveller may book it. */
export interface NightAvailability {
  /** The night, YYYY-MM-DD. */
  date: string;
  available: boolean;
}

/** The nights a listing's confirmed bookings take in a calendar year, and the cap its city sets on them (feature 93); `cap` is `null` when none is set. */
export interface NightsBookedInYear {
  year: number;
  nights: number;
  cap: number | null;
}
