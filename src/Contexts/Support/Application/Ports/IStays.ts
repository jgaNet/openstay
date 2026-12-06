/**
 * A stay as Booking states it to Support (ADR 74): its traveller, its check-out, whether it took place on the day asked, whether the
 * account asking may read its booking, and whether that account is on the host side. Support owns the question; Booking's read model
 * answers it.
 */
export interface StayAsked {
  bookingId: string;
  travellerId: string;
  /** The check-in day: a claim is opened from it on (feature arrival-held-payout). */
  checkIn: string;
  checkOut: string;
  /** Whether the stay has begun on the day asked: confirmed, checked in, and not unpaid past its deadline. */
  begun: boolean;
  tookPlace: boolean;
  mayRead: boolean;
  hostSide: boolean;
  /** The currency the booking is in, ISO 4217: a claim's amount and its refund are in it (ADR 86). */
  currency: string;
}

export interface IStays {
  /** The stay of the booking as Booking states it, or null when there is no booking with that id. */
  findStay(bookingId: string, accountId: string, today: string, at: Date): Promise<StayAsked | null>;
}
