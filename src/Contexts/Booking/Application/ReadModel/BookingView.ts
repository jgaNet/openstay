import { BookingLine } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { CancelledBy, RefundStatus } from '@Contexts/Booking/Domain/Booking/Refund';
import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';
import { NightlyPriceView } from '@Contexts/Booking/Application/ReadModel/NightlyPriceView';

/**
 * A booking as a screen reads it: what the quote showed, and its status as of the moment it is read. A request that
 * waits for its host carries the moment it expires; a request whose time has passed reads as expired. A cancelled booking
 * says who cancelled it, when, and what is owed back, and where that refund stands: owed, pending with the provider, or refunded.
 */
export interface BookingView {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: BookingLine[];
  /** The price of each night of the stay the booking is on, in date order: the nights the Nights line adds up. */
  nightlyPrices: NightlyPriceView[];
  total: number;
  cancellationPolicy: string;
  /** The house rules the quote showed, as the traveller accepted them. */
  houseRules: HouseRules;
  status: BookingStatus;
  expiresAt?: string;
  /** When the booking's payment is due by, once it is confirmed; shown inside `payment` as `dueBy`. */
  paymentDueBy?: string;
  cancellation?: { by: CancelledBy; at: string; refundable: number };
  refund?: { amount: number; status: RefundStatus };
  /** The booking's payment: null for a request still waiting, which owes nothing yet (docs/adr/0029-paying-a-booking.md). */
  payment?: {
    status: 'due' | 'pending' | 'requires_action' | 'paid' | 'declared';
    /** Whether the provider said the payment succeeded; false for one the host declared paid (docs/adr/0038-direct-payment-declared-by-the-host.md). */
    verified: boolean;
    amount: number;
    fee: number;
    /** What has been refunded of it so far, in cents. */
    refunded: number;
    actionUrl?: string;
    dueBy?: string;
    /** Whether the traveller's bank took the payment back and the dispute is still open (docs/adr/0041-disputes.md). */
    disputed: boolean;
    /** How the dispute closed, once it did: won, or lost. */
    dispute?: { outcome: 'won' | 'lost' };
  } | null;
  /** The other party's email, once the booking is confirmed (and after, while cancelled); absent before. */
  contact?: { email: string };
}
