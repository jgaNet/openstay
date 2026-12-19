/**
 * A stay as Booking states it to another context that asks (ADR 59): who its traveller is, its check-out, whether it took place on
 * the day asked, and whether the account asking may read the booking (its traveller, its host, or a member of the listing's
 * organisation, as Booking reads its own booking).
 */
export interface StayFacts {
  bookingId: string;
  listingId: string;
  travellerId: string;
  /** The check-in day, YYYY-MM-DD. */
  checkIn: string;
  checkOut: string;
  /** Confirmed, its check-in on or before the day asked, and not unpaid past its deadline: the stay has begun (feature arrival-held-payout). */
  begun: boolean;
  /** Confirmed, its check-out on or before the day asked (the traveller leaves that day, ADR 186), and not unpaid past its deadline (which counts as lapsed, ADR 34). */
  tookPlace: boolean;
  mayRead: boolean;
  /** Whether the account is on the host side: the listing's host, or the owner or a manager of the organisation it is in (ADR 74). */
  hostSide: boolean;
  /** The currency every amount of the booking is in, ISO 4217 (ADR 86). */
  currency: string;
}

export interface IStayFacts {
  /** The stay of the booking, or null when there is none; `today` and `at` are the day and the instant the clock gives. */
  findStay(bookingId: string, accountId: string, today: string, at: Date): Promise<StayFacts | null>;
}
