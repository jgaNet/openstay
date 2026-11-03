/**
 * A payout as a host's screen lists it: the bookings it pays for, the amount in cents, whether the provider paid it, failed it, or is yet
 * to say, and when it was made.
 */
export interface PayoutReadModel {
  id: string;
  bookingIds: string[];
  amount: number;
  status: 'pending' | 'paid' | 'failed';
  at: string;
}
