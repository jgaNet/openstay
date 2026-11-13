/** What Booking counts for the dashboard, in Backoffice's words, answered by an adapter over Booking's read model (feature 99). */
export interface IBookingCounts {
  /** The bookings made from `from` (included) to `to` (excluded), instants as ISO strings, whatever their status since. */
  madeBetween(from: string, to: string): Promise<number>;
}
