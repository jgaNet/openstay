/** A receipt, as the traveller reads it: its number, its kind, the booking it is for, its amount in cents and when it was issued. */
export interface ReceiptView {
  number: number;
  kind: 'payment' | 'refund';
  bookingId: string;
  amount: number;
  at: string;
}
