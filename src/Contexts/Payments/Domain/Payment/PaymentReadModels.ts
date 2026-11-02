/**
 * Where a booking's payment is: `due` until it is paid, `pending` while a payment is under way at the provider, `requires_action`
 * while the traveller must act at the bank (strong authentication), `paid` once it is.
 */
export type PaymentStatus = 'due' | 'pending' | 'requires_action' | 'paid';

/**
 * A booking's payment as a screen reads it: the amount the booking owes, the status, and the fee the provider took (0 until paid).
 * `actionUrl` is the page the traveller acts on, present only while the payment requires the traveller's action.
 */
export interface PaymentView {
  id: string;
  bookingId: string;
  status: PaymentStatus;
  amount: number;
  fee: number;
  actionUrl?: string;
}

/**
 * What paying answers: the provider's payment id and the page the traveller pays on, as the provider gave them. `actionUrl` is
 * present only while the payment requires the traveller's action, and it is the page to act on then (ADR 33).
 */
export interface PaymentOffer {
  paymentId: string;
  payUrl: string;
  actionUrl?: string;
}
