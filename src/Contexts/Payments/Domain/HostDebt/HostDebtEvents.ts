import { DomainEvent } from '@Architecture/Domain';

/**
 * A refund was owed on a booking whose payout was already opened (ADR 161): the payout pays what it was opened for, so the host owes
 * Akoste what the refund took of it. `owed` is what the host owes in the currency once this is counted.
 */
export class HostDebtIncurredEvent extends DomainEvent<{
  debtId: string;
  movementId: string;
  hostId: string;
  currency: string;
  bookingId: string;
  refundId: string;
  payoutId: string;
  amount: number;
  owed: number;
  at: string;
}> {}

/** What the host owes was deducted from a payout opened for them (ADR 161): the payout pays that much less. */
export class HostDebtDeductedEvent extends DomainEvent<{
  debtId: string;
  hostId: string;
  currency: string;
  payoutId: string;
  amount: number;
  owed: number;
  at: string;
}> {}

/**
 * A payout the provider said failed moved no money (ADR 38, ADR 161): what it deducted is owed again, and what the host owed because a
 * refund came after it is no longer owed, since the payout that gives way to it is computed after the refund.
 */
export class HostDebtRestoredEvent extends DomainEvent<{
  debtId: string;
  hostId: string;
  currency: string;
  payoutId: string;
  /** What the failed payout had deducted, owed again. */
  restored: number;
  /** What the host owed because of refunds made after the failed payout was opened, no longer owed. */
  cancelled: number;
  owed: number;
  at: string;
}> {}
