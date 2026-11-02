/** Where a booking's payment is: `due` until it is paid, `pending` while a payment is under way at the provider, `paid` once it is. */
export type PaymentStatus = 'due' | 'pending' | 'paid';

/** A booking's payment as a screen reads it: the amount the booking owes, the status, and the fee the provider took (0 until paid). */
export interface PaymentView {
  id: string;
  bookingId: string;
  status: PaymentStatus;
  amount: number;
  fee: number;
}

/** What paying answers: the provider's payment id and the page the traveller pays on, as the provider gave them. */
export interface PaymentOffer {
  paymentId: string;
  payUrl: string;
}
