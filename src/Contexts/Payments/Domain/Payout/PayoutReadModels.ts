import { HostDebtView } from '@Contexts/Payments/Domain/HostDebt/HostDebtReadModels';

/**
 * A payout's status: owed, then pending, then paid (ADR 37); or failed, which is final, and gives way to a new payout for the booking
 * (ADR 38). A host lists the payouts the provider accepted: pending, paid or failed.
 */
export type PayoutStatus = 'owed' | 'pending' | 'paid' | 'failed';

/** A payout as a host reads it in their list, the most recent first (`at` is when the provider accepted it). */
export interface PayoutView {
  id: string;
  bookingIds: string[];
  /** What the payout paid the host: what the bookings earned less `deducted`. */
  amount: number;
  /** What the host owed Akoste and the payout deducted (ADR 161): 0 when nothing was owed. */
  deducted: number;
  /** The currency of the amount, ISO 4217 (ADR 86). */
  currency: string;
  status: 'pending' | 'paid' | 'failed';
  at: string;
}

/**
 * What a host reads of their payouts: the payouts, the most recent first, and what they owe Akoste in each currency they ever owed in,
 * with its movements (ADR 161); `debts` is empty for a host who never owed anything.
 */
export interface MyPayoutsView {
  items: PayoutView[];
  debts: HostDebtView[];
}
