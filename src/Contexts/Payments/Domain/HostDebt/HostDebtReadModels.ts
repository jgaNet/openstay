/**
 * A movement of what a host owes Akoste (ADR 161): `incurred` by a refund made after the booking's payout was opened, `deducted` from a
 * later payout, `restored` when the payout that deducted it failed, `cancelled` when the payout the refund came after failed, since the
 * payout that gives way to it pays the booking less the refund already.
 */
export type HostDebtMovementKind = 'incurred' | 'deducted' | 'restored' | 'cancelled';

/** What a host owes in one currency, as they read it beside their payouts: the balance, and every movement of it, the most recent first. */
export interface HostDebtView {
  /** ISO 4217: a host's debt is kept per currency, as payouts are (ADR 86). */
  currency: string;
  /** What the host still owes, in the minor unit of `currency`: deducted from their next payouts in that currency. */
  owed: number;
  movements: {
    kind: HostDebtMovementKind;
    amount: number;
    /** The booking refunded, for a movement `incurred`; null otherwise. */
    bookingId: string | null;
    /** The payout the movement is about: the one the refund came after, or the one that deducted it. */
    payoutId: string;
    at: string;
  }[];
}
