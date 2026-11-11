import { ClaimRefundView } from '@Contexts/Support/Domain/Claim/ReadModels';

/**
 * The refund a claim's decision made, as Payments says it (request 72, ADR 75): Support owns the question, Payments' read model answers it.
 * The answer is the amount refunded or owed and where it is, or null when no refund was made of the claim's decision.
 */
export interface IClaimRefunds {
  findByClaim(claimId: string): Promise<ClaimRefundView | null>;
}
