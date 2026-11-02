/** A host's payout, as the host reads it: the bookings it pays for, its amount in cents, pending or paid, and when it was opened. */
export interface PayoutView {
  id: string;
  bookingIds: string[];
  amount: number;
  status: 'pending' | 'paid';
  at: string;
}
