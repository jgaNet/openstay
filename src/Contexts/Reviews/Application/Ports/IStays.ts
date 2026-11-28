/**
 * A stay as Booking states it to Reviews (ADR 59): its traveller, its listing, its check-out, whether it took place on the day asked,
 * and whether the account asking may read its booking. Reviews owns the question; Booking's read model answers it.
 */
export interface StayAsked {
  bookingId: string;
  listingId: string;
  travellerId: string;
  checkOut: string;
  tookPlace: boolean;
  mayRead: boolean;
}

export interface IStays {
  /** The stay of the booking as Booking states it, or null when there is no booking with that id. */
  findStay(bookingId: string, accountId: string, today: string, at: Date): Promise<StayAsked | null>;
}
