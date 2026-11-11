import { DomainEvent } from '@Architecture/Domain';

import { DecisionOutcome, OpenedBy } from './DTOs';

/** A claim was opened on a stay that took place, by one side of it. */
export class ClaimOpenedEvent extends DomainEvent<{
  claimId: string;
  bookingId: string;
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

/** An administrator decided a claim, once. Its policy says the decision for the audit log (ADR 74). */
export class ClaimDecidedEvent extends DomainEvent<{
  claimId: string;
  bookingId: string;
  outcome: DecisionOutcome;
  note: string;
  by: string;
  at: string;
}> {}
