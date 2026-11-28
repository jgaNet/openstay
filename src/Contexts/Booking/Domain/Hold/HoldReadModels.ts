/** A hold still running, as its traveller reads it. */
export interface HoldView {
  id: string;
  listingId: string;
  /** The first night, YYYY-MM-DD. */
  checkIn: string;
  /** The day the stay ends, YYYY-MM-DD. */
  checkOut: string;
  guests: number;
  /** When the hold ends by itself, an ISO instant. */
  expiresAt: string;
}
