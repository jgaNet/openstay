/** A hold a traveller has still running, as a screen shows it: its stay and the time it runs until (ADR 24). */
export interface HoldReadModel {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}
