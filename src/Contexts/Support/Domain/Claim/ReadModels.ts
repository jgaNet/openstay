import { ClaimAnswer, ClaimDecision, ClaimStatus, OpenedBy } from './DTOs';

/**
 * A refund made of a claim's decision, as Payments says it: the amount refunded or owed, and where it is. `owed` is decided but not yet
 * asked of the provider, `pending` is asked and not yet succeeded, `refunded` is the provider's `refund.succeeded` (request 72).
 */
export type ClaimRefundStatus = 'owed' | 'pending' | 'refunded';

export interface ClaimRefundView {
  amount: number;
  status: ClaimRefundStatus;
}

/** A claim as the traveller, the host side and the administrators read it (request 71). */
export interface ClaimView {
  id: string;
  bookingId: string;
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
  refund: ClaimRefundView | null;
}
