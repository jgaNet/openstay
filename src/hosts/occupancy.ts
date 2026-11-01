/** How one listing is booked over a range of nights. `occupancy` is the booked share of the available nights, a whole percentage rounded down. */
export interface Occupancy {
  readonly listingId: string;
  readonly availableNights: number;
  readonly bookedNights: number;
  readonly occupancy: number;
}

/**
 * The occupancy of a listing over a range of `nightCount` nights, of which `blocked` are blocked by the host and `booked`
 * are taken by confirmed bookings and not blocked. A night not blocked is available; the occupancy is 0 when none is.
 */
export function occupancyOf(listingId: string, nightCount: number, blocked: number, booked: number): Occupancy {
  const availableNights = nightCount - blocked;
  return {
    listingId,
    availableNights,
    bookedNights: booked,
    occupancy: availableNights === 0 ? 0 : Math.floor((booked * 100) / availableNights),
  };
}
