import { ClaimAnswer, ClaimDecision, ClaimKind, ClaimStatus, OpenedBy } from './DTOs';

/**
 * A refund made of a claim's decision, as Payments says it: the amount refunded or owed, and where it is. `owed` is decided but not yet
 * asked of the provider, `pending` is asked and not yet succeeded, `refunded` is the provider's `refund.succeeded` (request 72).
 */
export type ClaimRefundStatus = 'owed' | 'pending' | 'refunded';

export interface ClaimRefundView {
  amount: number;
  /** The currency of the refund: the booking's (ADR 86). */
  currency: string;
  status: ClaimRefundStatus;
}

/** A claim as the traveller, the host side and the administrators read it (request 71). */
export interface ClaimView {
  id: string;
  bookingId: string;
  /** `damage` for a host's claim against an event venue's deposit, `stay` otherwise (the event-venues storm). */
  kind: ClaimKind;
  openedBy: OpenedBy;
  amount: number;
  description: string;
  createdAt: string;
  answer: ClaimAnswer | null;
  status: ClaimStatus;
  decision: ClaimDecision | null;
}

/** One claim, as it is read on its own: with the refund its decision made, or null when there is none (request 72). */
export interface ClaimDetailView extends ClaimView {
  /** The currency of the claim's amount and its refund: the booking's, ISO 4217 (ADR 86). */
  currency: string;
  refund: ClaimRefundView | null;
}
