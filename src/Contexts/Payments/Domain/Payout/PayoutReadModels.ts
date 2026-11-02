/** A payout's status as a host reads it: owed payouts are not listed; a payout is pending, then paid (ADR 37). */
export type PayoutStatus = 'owed' | 'pending' | 'paid';

/** A payout as a host reads it in their list, the most recent first (`at` is when the provider accepted it). */
export interface PayoutView {
  id: string;
  bookingIds: string[];
  amount: number;
  status: 'pending' | 'paid';
  at: string;
}
