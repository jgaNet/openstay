import { ClaimAnswer, ClaimDecision, ClaimStatus, OpenedBy } from './DTOs';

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
