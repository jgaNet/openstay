import { BookingPayment } from '@Contexts/Booking/Application/ReadModel/BookingPayment';
import { BookingStatus, Cancellation, Refund, statusShownAt } from '@Contexts/Booking/Domain/Booking/Booking';
import { HouseRules, QuotedNight, QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * A booking as the traveller and the host read it: its stay, its lines, its total, its policy and its status. `expiresAt`
 * is given only to a request still waiting for its host (ADR 8). `cancellation` and `refund` are given only to a cancelled
 * booking: what the cancellation records, and what it says is owed back, which nothing has paid yet (ADR 9).
 */
export interface BookingReadModel {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  /** The price of each night of the stay, before any discount: the quote's, or the new stay's after a change of dates (feature 44). */
  nightlyPrices: QuotedNight[];
  cancellationPolicy: string;
  houseRules: HouseRules;
  status: BookingStatus;
  expiresAt: string | null;
  /** When a confirmed booking's payment is due, ISO 8601: a booking unpaid past it lapses (ADR 34). Given once confirmed. */
  paymentDueBy?: string;
  cancellation?: Cancellation;
  refund?: Refund;
  /** Given only to a booking that was confirmed, and to its other party: the email they signed up with (ADR 10). */
  contact?: { email: string };
  /** The booking's payment, as Payments says it; null for a request still waiting for its host (ADR 32). */
  payment?: BookingPayment | null;
}

/**
 * The booking as it shows at `at`: a request whose time is up reads as expired, whether or not anyone has expired it yet, and
 * a booking that is no longer waiting shows no `expiresAt` (ADR 8).
 */
export function bookingShownAt(booking: BookingReadModel, at: string): BookingReadModel {
  const status = statusShownAt(booking, at);
  return { ...booking, status, expiresAt: status === 'requested' ? booking.expiresAt : null };
}
