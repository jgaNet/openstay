/**
 * One listing's occupancy over a range of nights, as a host's dashboard shows it (ADR 25): the nights it could be booked (those
 * its host did not block), the nights confirmed bookings take of them, and the booked nights as a whole percentage of the
 * bookable ones, rounded down (0 when none are bookable).
 */
export interface OccupancyReadModel {
  listingId: string;
  availableNights: number;
  bookedNights: number;
  occupancy: number;
}
