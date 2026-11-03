import type { Booking } from '../bookings/booking';

/**
 * Where a payment stands: `requires_payment` while the traveller may still pay it at the provider, `requires_action` while
 * the provider holds it until the traveller acts at the page it gave (strong authentication), `succeeded` once the
 * provider says so, `failed` when it says the payment did not go through.
 */
export const PAYMENT_STATUSES = ['requires_payment', 'requires_action', 'succeeded', 'failed'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** A payment of a booking's total, made at the payment provider, which is the one that gave it its id. */
export interface Payment {
  readonly id: string;
  readonly bookingId: string;
  readonly amount: number;
  readonly status: PaymentStatus;
  readonly payUrl: string;
  /** The page where the traveller acts, as the provider gave it with `requires_action`. Only such a payment has one. */
  readonly actionUrl?: string;
  /** The provider's fee for the payment, in cents. Only a succeeded payment has one. */
  readonly fee?: number;
  readonly createdAt: string;
}

/**
 * The payment of a booking as it stands: `due` until it is paid, `pending` while a payment is under way, `requires_action`
 * while a payment waits for the traveller to act at `actionUrl`, `paid` once a payment succeeded at the provider, and
 * `declared` once its host declared it paid directly, which OpenStay has no proof of. `fee` is 0
 * until paid, then the provider's fee for the payment that succeeded. `verified` is true only when the provider said a
 * payment succeeded: `paid`, never `declared`. `refunded` is the amount the provider has refunded so far, 0 until
 * something is. `dueBy` is the time the booking owes its payment by: it is shown while the payment is still owed, on a
 * confirmed or lapsed booking, and not once it is paid or declared.
 */
export interface BookingPayment {
  readonly status: 'due' | 'pending' | 'requires_action' | 'paid' | 'declared';
  readonly amount: number;
  readonly fee: number;
  readonly verified: boolean;
  readonly refunded: number;
  /** Where the traveller acts. Only while the payment requires action. */
  readonly actionUrl?: string;
  /** The payment deadline. Only while the payment is owed, on a confirmed or lapsed booking. */
  readonly dueBy?: string;
}

/**
 * The payment of `booking`, given its `payments`, the oldest first, the time it is `dueBy` (see the booking store), the
 * `refunded` amount so far, and whether its host declared it paid directly (`declaredPaid`). A booking confirmed at once,
 * or a request once accepted, owes its total; a waiting, declined or expired request owes nothing yet, so it has none. A
 * paid booking shows the fee of the payment that succeeded. A payment that requires action shows the page the traveller
 * acts at. A declared booking shows `declared`, even once cancelled, as its host declared it before. A cancelled booking
 * has a payment only if one was made before it was cancelled, and a lapsed booking only if one was made before it lapsed.
 */
export function bookingPaymentOf(
  booking: Booking,
  payments: readonly Payment[],
  dueBy?: string,
  refunded = 0,
  declaredPaid = false,
): BookingPayment | null {
  const payment = paymentStateOf(booking, payments, declaredPaid);
  if (payment === null) {
    return null;
  }
  const withRefunds = { ...payment, verified: payment.status === 'paid', refunded };
  if (payment.status === 'paid' || payment.status === 'declared' || dueBy === undefined) {
    return withRefunds;
  }
  return { ...withRefunds, dueBy };
}

function paymentStateOf(
  booking: Booking,
  payments: readonly Payment[],
  declaredPaid: boolean,
): Omit<BookingPayment, 'refunded' | 'verified'> | null {
  const paid = payments.find(payment => payment.status === 'succeeded');
  if (paid) {
    return { status: 'paid', amount: booking.total, fee: paid.fee ?? 0 };
  }
  if (declaredPaid) {
    return { status: 'declared', amount: booking.total, fee: 0 };
  }
  const acting = payments.find(payment => payment.status === 'requires_action');
  if (acting) {
    return { status: 'requires_action', amount: booking.total, fee: 0, actionUrl: acting.actionUrl };
  }
  if (payments.some(payment => payment.status === 'requires_payment')) {
    return { status: 'pending', amount: booking.total, fee: 0 };
  }
  if (booking.status === 'confirmed') {
    return { status: 'due', amount: booking.total, fee: 0 };
  }
  return null;
}
