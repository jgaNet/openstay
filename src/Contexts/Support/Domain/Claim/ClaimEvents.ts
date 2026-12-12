import { DomainEvent } from '@Architecture/Domain';

import { ClaimKind, DecisionOutcome, OpenedBy } from './DTOs';

/** A claim was opened on a stay that took place, by one side of it. */
export class ClaimOpenedEvent extends DomainEvent<{
  claimId: string;
  bookingId: string;
  kind: ClaimKind;
  openedBy: OpenedBy;
  amount: number;
  at: string;
}> {}

/** The other side answered a claim. */
export class ClaimAnsweredEvent extends DomainEvent<{
  claimId: string;
  bookingId: string;
  by: string;
  at: string;
}> {}

/**
 * An administrator decided a claim, once. Its policies say the decision for the audit log (ADR 74) and, for a decision for the traveller
 * with an amount, the refund it owes (request 72, ADR 75).
 */
export class ClaimDecidedEvent extends DomainEvent<{
  claimId: string;
  bookingId: string;
  kind: ClaimKind;
  outcome: DecisionOutcome;
  note: string;
  amount: number | null;
  by: string;
  at: string;
}> {}
