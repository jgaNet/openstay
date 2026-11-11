/**
 * A stay as Booking states it to Support (ADR 74): its traveller, its check-out, whether it took place on the day asked, whether the
 * account asking may read its booking, and whether that account is on the host side. Support owns the question; Booking's read model
 * answers it.
 */
export interface StayAsked {
  bookingId: string;
  travellerId: string;
  checkOut: string;
  tookPlace: boolean;
  mayRead: boolean;
  hostSide: boolean;
}

export interface IStays {
  /** The stay of the booking as Booking states it, or null when there is no booking with that id. */
  findStay(bookingId: string, accountId: string, today: string, at: Date): Promise<StayAsked | null>;
}
