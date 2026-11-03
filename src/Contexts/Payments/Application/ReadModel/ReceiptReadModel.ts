/**
 * A receipt as a traveller's screen lists it: its number, whether it is for a payment or a refund, its booking, the amount in cents
 * (positive, for a refund too) and when the provider confirmed the movement.
 */
export interface ReceiptReadModel {
  number: number;
  kind: 'payment' | 'refund';
  bookingId: string;
  amount: number;
  at: string;
}
