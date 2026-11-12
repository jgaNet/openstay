/**
 * A payout's status: owed, then pending, then paid (ADR 37); or failed, which is final, and gives way to a new payout for the booking
 * (ADR 38). A host lists the payouts the provider accepted: pending, paid or failed.
 */
export type PayoutStatus = 'owed' | 'pending' | 'paid' | 'failed';

/** A payout as a host reads it in their list, the most recent first (`at` is when the provider accepted it). */
export interface PayoutView {
  id: string;
  bookingIds: string[];
  amount: number;
  /** The currency of the amount, ISO 4217 (ADR 86). */
  currency: string;
  status: 'pending' | 'paid' | 'failed';
  at: string;
}
