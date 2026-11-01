/** A hold a traveller has running, as the traveller reads it: the stay it holds, and the moment it runs out. */
export interface HoldView {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}
