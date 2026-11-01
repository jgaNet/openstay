/** One listing's occupancy over a range of nights: the nights it could be booked, the ones taken, and the percentage. */
export interface HostOccupancy {
  listingId: string;
  availableNights: number;
  bookedNights: number;
  /** The booked nights as a whole percentage of the available ones, rounded down; 0 when none is available. */
  occupancy: number;
}
